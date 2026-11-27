import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService, Benutzer, ROLLEN_TEXT, Rolle } from '../auth.service';
import { AKTION_TEXT, Aktion, BenutzerService, ProtokollEintrag } from '../benutzer.service';
import { fehlerText } from '../../fehler-text';
import { AnfragenService } from '../../anfragen/anfragen.service';
import { PersonAuswahlDialog } from '../../anfragen/person-auswahl-dialog/person-auswahl-dialog';
import { Person } from '../../features/family-tree/person.model';

type Reiter = 'benutzer' | 'protokoll';

/** Benutzerverwaltung für Administratoren: alle Konten überblicken und steuern, Aktionen nachvollziehen. */
@Component({
  selector: 'app-verwaltung-page',
  imports: [ReactiveFormsModule, DatePipe, RouterLink, PersonAuswahlDialog],
  templateUrl: './verwaltung-page.html',
  styleUrl: './verwaltung-page.css',
})
export class VerwaltungPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly service = inject(BenutzerService);
  private readonly anfragen = inject(AnfragenService);
  private readonly fb = inject(FormBuilder);

  protected readonly rollenText = ROLLEN_TEXT;
  protected readonly rollen: Rolle[] = ['leser', 'bearbeiter', 'admin'];
  protected readonly rollenHilfe: Record<Rolle, string> = {
    leser: 'только просматривает дерево',
    bearbeiter: 'добавляет и изменяет людей, может печатать',
    admin: 'всё, включая пользователей, экспорт и резервные копии',
  };

  readonly reiter = signal<Reiter>('benutzer');
  readonly benutzer = signal<Benutzer[]>([]);
  readonly protokoll = signal<ProtokollEintrag[]>([]);
  readonly protokollFilter = signal<number | undefined>(undefined);
  readonly suche = signal('');
  readonly rollenFilter = signal<Rolle | ''>('');
  readonly neuOffen = signal(false);
  readonly meldung = signal<{ text: string; fehler?: boolean } | undefined>(undefined);
  readonly beschaeftigt = signal(false);
  /** Benutzer, für den gerade eine Person im Baum ausgewählt wird */
  readonly verknuepfenFuer = signal<Benutzer | undefined>(undefined);

  /** Bereits verknüpfte Personen: personId -> Benutzername */
  readonly vergeben = computed(() => new Map(
    this.benutzer().filter(b => b.personId).map(b => [b.personId!, b.benutzername] as const),
  ));

  readonly gefiltert = computed(() => {
    const s = this.suche().trim().toLowerCase();
    const r = this.rollenFilter();
    return this.benutzer().filter(b =>
      (!r || b.rolle === r) && (!s || b.benutzername.toLowerCase().includes(s) || b.anzeigename.toLowerCase().includes(s)));
  });

  readonly statistik = computed(() => {
    const l = this.benutzer();
    return {
      gesamt: l.length,
      admin: l.filter(b => b.rolle === 'admin').length,
      bearbeiter: l.filter(b => b.rolle === 'bearbeiter').length,
      leser: l.filter(b => b.rolle === 'leser').length,
      gesperrt: l.filter(b => b.gesperrt).length,
      online: l.filter(b => (b.sitzungen ?? 0) > 0).length,
    };
  });

  readonly neuForm = this.fb.nonNullable.group({
    benutzername: ['', [Validators.required, Validators.pattern(/^[\p{L}\d._-]{3,40}$/u)]],
    anzeigename: ['', Validators.maxLength(60)],
    passwort: ['', [Validators.required, Validators.minLength(8)]],
    rolle: ['leser' as Rolle, Validators.required],
  });

  ngOnInit(): void {
    void this.benutzerLaden();
  }

  istIch(b: Benutzer): boolean {
    return b.id === this.auth.benutzer()?.id;
  }

  // ===== Reiter =====
  async protokollZeigen(benutzerId?: number): Promise<void> {
    this.reiter.set('protokoll');
    this.protokollFilter.set(benutzerId);
    await this.protokollLaden();
  }

  async protokollFilterGewaehlt(e: Event): Promise<void> {
    const wert = (e.target as HTMLSelectElement).value;
    this.protokollFilter.set(wert ? Number(wert) : undefined);
    await this.protokollLaden();
  }

  /** Russische Beschriftung; unbekannte (neuere) Aktionen werden roh angezeigt. */
  aktionBeschriftung(a: string): string {
    return (AKTION_TEXT as Record<string, string>)[a] ?? a;
  }

  istWarnung(a: Aktion): boolean {
    return a === 'anmeldung-fehlgeschlagen' || a.endsWith('geloescht') || a === 'reset' || a === 'import' || a === 'backup-wiederhergestellt';
  }

  // ===== Aktionen =====
  async anlegen(): Promise<void> {
    if (this.neuForm.invalid) {
      this.neuForm.markAllAsTouched();
      return;
    }
    await this.ausfuehren(async () => {
      const b = await this.service.anlegen(this.neuForm.getRawValue());
      this.neuForm.reset({ rolle: 'leser' });
      this.neuOffen.set(false);
      return `Пользователь «${b.benutzername}» создан. Сообщите ему логин и пароль лично.`;
    });
  }

  async rolleAendern(b: Benutzer, e: Event): Promise<void> {
    const select = e.target as HTMLSelectElement;
    const rolle = select.value as Rolle;
    await this.ausfuehren(async () => {
      await this.service.aendern(b.id, { rolle });
      return `Права «${b.benutzername}»: ${ROLLEN_TEXT[rolle]}`;
    });
    select.value = this.benutzer().find(x => x.id === b.id)?.rolle ?? b.rolle; // bei Fehler zurücksetzen
  }

  async sperreUmschalten(b: Benutzer): Promise<void> {
    const sperren = !b.gesperrt;
    if (sperren && !confirm(`Заблокировать «${b.benutzername}»?\n\nПользователь будет сразу отключён и не сможет войти, пока вы его не разблокируете.`)) return;
    await this.ausfuehren(async () => {
      await this.service.aendern(b.id, { gesperrt: sperren });
      return sperren ? `«${b.benutzername}» заблокирован` : `«${b.benutzername}» разблокирован`;
    });
  }

  async passwortZuruecksetzen(b: Benutzer): Promise<void> {
    const neu = prompt(`Новый пароль для «${b.benutzername}» (не менее 8 символов):`);
    if (neu === null) return;
    await this.ausfuehren(async () => {
      await this.service.aendern(b.id, { passwort: neu });
      return `Пароль для «${b.benutzername}» изменён, все его сеансы завершены.`;
    });
  }

  async sitzungenBeenden(b: Benutzer): Promise<void> {
    if (!confirm(`Завершить все сеансы «${b.benutzername}»? Ему нужно будет войти заново на всех устройствах.`)) return;
    await this.ausfuehren(async () => {
      const r = await this.service.sitzungenBeenden(b.id);
      return `Завершено сеансов: ${r.anzahl}`;
    });
  }

  async personGewaehlt(b: Benutzer, p: Person): Promise<void> {
    const name = `${p.vorname} ${p.nachname}`.trim();
    const text = b.personName
      ? `Изменить связь «${b.benutzername}»: «${b.personName}» → «${name}»?`
      : `Связать «${b.benutzername}» с человеком «${name}»?`;
    if (!confirm(text)) return;
    this.verknuepfenFuer.set(undefined);
    await this.ausfuehren(async () => {
      await this.anfragen.verknuepfungSetzen(b.id, p.id);
      void this.anfragen.anzahlLaden(); // offene Anfragen können dadurch erledigt sein
      return `«${b.benutzername}» связан с «${name}»`;
    });
  }

  async verknuepfungLoesen(b: Benutzer): Promise<void> {
    if (!confirm(`Отвязать «${b.benutzername}» от человека «${b.personName}»?\n\nПользователь больше не сможет изменять эти данные. Он может снова отправить запрос «Это я».`)) return;
    await this.ausfuehren(async () => {
      await this.anfragen.verknuepfungLoesen(b.id);
      return `«${b.benutzername}» отвязан от «${b.personName}»`;
    });
  }

  async loeschen(b: Benutzer): Promise<void> {
    if (!confirm(`Удалить пользователя «${b.benutzername}» навсегда?\n\nЕго записи в журнале сохранятся.`)) return;
    await this.ausfuehren(async () => {
      await this.service.loeschen(b.id);
      return `Пользователь «${b.benutzername}» удалён`;
    });
  }

  // ===== intern =====
  private async benutzerLaden(): Promise<void> {
    try {
      this.benutzer.set(await this.service.liste());
    } catch (e) {
      this.meldung.set({ text: fehlerText(e, 'Не удалось загрузить пользователей'), fehler: true });
    }
  }

  async protokollLaden(): Promise<void> {
    try {
      this.protokoll.set(await this.service.protokoll(this.protokollFilter()));
    } catch (e) {
      this.meldung.set({ text: fehlerText(e, 'Не удалось загрузить журнал'), fehler: true });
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
      await this.benutzerLaden();
      this.beschaeftigt.set(false);
    }
  }
}
