import { Component, OnInit, inject, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { BackupInfo, DatenService } from '../daten.service';
import { FamilyService } from '../family.service';
import { fehlerText } from '../../../fehler-text';
import { AuthService } from '../../../auth/auth.service';

@Component({
  selector: 'app-daten-dialog',
  imports: [DatePipe],
  templateUrl: './daten-dialog.html',
  styleUrl: './daten-dialog.css',
  host: { '(document:keydown.escape)': 'geschlossen.emit()' },
})
export class DatenDialog implements OnInit {
  protected readonly daten = inject(DatenService);
  protected readonly family = inject(FamilyService);
  protected readonly auth = inject(AuthService);

  readonly geschlossen = output<void>();
  /** Der ganze Baum soll gedruckt / als PDF gespeichert werden. */
  readonly drucken = output<void>();

  readonly backups = signal<BackupInfo[]>([]);
  readonly beschaeftigt = signal(false);
  readonly meldung = signal<{ text: string; fehler?: boolean } | undefined>(undefined);
  readonly alteDaten = signal(inject(AuthService).istAdmin() ? inject(FamilyService).alteBrowserDaten() : undefined);

  protected readonly artText: Record<BackupInfo['art'], string> = {
    'manuell': 'Вручную',
    'auto': 'Автоматически',
    'vor-import': 'Перед импортом',
    'vor-reset': 'Перед сбросом',
    'vor-wiederherstellung': 'Перед восстановлением',
  };

  ngOnInit(): void {
    if (this.auth.istAdmin()) void this.backupsLaden();
  }

  async backupErstellen(): Promise<void> {
    await this.ausfuehren(async () => {
      await this.daten.backupErstellen();
      await this.backupsLaden();
      return 'Резервная копия создана';
    });
  }

  async wiederherstellen(b: BackupInfo): Promise<void> {
    const text = `Восстановить копию от ${new Date(b.erstelltAm).toLocaleString('ru-RU')} (${b.anzahlPersonen} чел.)?\n\n`
      + 'Текущие данные будут заменены. Перед этим автоматически создаётся резервная копия.';
    if (!confirm(text)) return;
    await this.ausfuehren(async () => {
      await this.daten.backupWiederherstellen(b.name);
      await this.backupsLaden();
      return 'Данные восстановлены';
    });
  }

  async loeschen(b: BackupInfo): Promise<void> {
    if (!confirm('Удалить эту резервную копию навсегда?')) return;
    await this.ausfuehren(async () => {
      await this.daten.backupLoeschen(b.name);
      await this.backupsLaden();
      return 'Резервная копия удалена';
    });
  }

  async importieren(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const datei = input.files?.[0];
    input.value = ''; // gleiche Datei später erneut wählbar
    if (!datei) return;
    if (!confirm(`Импортировать «${datei.name}»?\n\nВсе текущие данные будут заменены. Перед этим автоматически создаётся резервная копия.`)) return;
    await this.ausfuehren(async () => {
      const anzahl = await this.daten.importieren(datei);
      await this.backupsLaden();
      return `Импортировано: ${anzahl} чел.`;
    });
  }

  async alteDatenUebernehmen(): Promise<void> {
    const alte = this.alteDaten();
    if (!alte || !confirm(`Перенести ${alte.length} чел. из браузера в базу данных?\n\nТекущие данные в базе будут заменены (с резервной копией).`)) return;
    await this.ausfuehren(async () => {
      const anzahl = await this.daten.personenImportieren(alte);
      this.family.alteBrowserDatenEntfernen();
      this.alteDaten.set(undefined);
      await this.backupsLaden();
      return `Перенесено: ${anzahl} чел.`;
    });
  }

  alteDatenVerwerfen(): void {
    if (!confirm('Удалить старые данные из браузера? База данных не изменится.')) return;
    this.family.alteBrowserDatenEntfernen();
    this.alteDaten.set(undefined);
  }

  async zuruecksetzen(): Promise<void> {
    if (!confirm('Сбросить все данные и загрузить начальные?\n\nПеред этим автоматически создаётся резервная копия.')) return;
    await this.ausfuehren(async () => {
      await this.daten.aufStartdatenZuruecksetzen();
      await this.backupsLaden();
      return 'Начальные данные загружены';
    });
  }

  groesse(bytes: number): string {
    return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} КБ` : `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
  }

  private async backupsLaden(): Promise<void> {
    try {
      this.backups.set(await this.daten.backups());
    } catch (e) {
      this.meldung.set({ text: fehlerText(e, 'Не удалось загрузить список копий'), fehler: true });
    }
  }

  /** Aktion mit Lade-Sperre und Erfolgs-/Fehlermeldung ausführen. */
  private async ausfuehren(aktion: () => Promise<string>): Promise<void> {
    this.beschaeftigt.set(true);
    this.meldung.set(undefined);
    try {
      this.meldung.set({ text: await aktion() });
    } catch (e) {
      const text = e instanceof Error && !('status' in e) ? e.message : fehlerText(e, 'Ошибка');
      this.meldung.set({ text, fehler: true });
    } finally {
      this.beschaeftigt.set(false);
    }
  }
}
