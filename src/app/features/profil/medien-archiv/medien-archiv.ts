import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { KATEGORIE_TEXT, MAX_DATEI_BYTES, MedienKategorie, MedienService, Medium } from '../medien.service';
import { fehlerText } from '../../../fehler-text';

/** Archiv einer Person: Fotos, Videos und Dokumente nach Kategorien. */
@Component({
  selector: 'app-medien-archiv',
  imports: [DatePipe],
  templateUrl: './medien-archiv.html',
  styleUrl: './medien-archiv.css',
  host: { '(document:keydown.escape)': 'offen.set(undefined)' },
})
export class MedienArchiv implements OnInit {
  private readonly service = inject(MedienService);

  readonly personId = input.required<string>();
  readonly darfHochladen = input(false);

  protected readonly kategorien = Object.keys(KATEGORIE_TEXT) as MedienKategorie[];
  protected readonly kategorieText = KATEGORIE_TEXT;

  readonly medien = signal<Medium[]>([]);
  readonly filter = signal<MedienKategorie | ''>('');
  readonly offen = signal<Medium | undefined>(undefined);
  readonly upKategorie = signal<MedienKategorie>('familienfotos');
  readonly upTitel = signal('');
  readonly fortschritt = signal('');
  readonly meldung = signal<{ text: string; fehler?: boolean } | undefined>(undefined);

  readonly gefiltert = computed(() => this.filter() ? this.medien().filter(m => m.kategorie === this.filter()) : this.medien());
  readonly anzahl = computed(() => {
    const z: Partial<Record<MedienKategorie, number>> = {};
    for (const m of this.medien()) z[m.kategorie] = (z[m.kategorie] ?? 0) + 1;
    return z;
  });

  ngOnInit(): void {
    void this.laden();
  }

  istBild(m: Medium): boolean { return m.mime.startsWith('image/'); }
  istVideo(m: Medium): boolean { return m.mime.startsWith('video/'); }

  groesse(b: number): string {
    return b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} КБ` : `${(b / 1024 / 1024).toFixed(1)} МБ`;
  }

  async hochladen(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const dateien = [...(input.files ?? [])];
    input.value = '';
    if (!dateien.length) return;
    this.meldung.set(undefined);
    const fehler: string[] = [];
    let ok = 0;
    for (const [i, datei] of dateien.entries()) {
      this.fortschritt.set(`Загрузка ${i + 1} из ${dateien.length}: ${datei.name}`);
      if (datei.size > MAX_DATEI_BYTES) { fehler.push(`${datei.name}: больше 50 МБ`); continue; }
      try {
        await this.service.hochladen(this.personId(), datei, this.upKategorie(), this.upTitel());
        ok++;
      } catch (err) {
        fehler.push(`${datei.name}: ${fehlerText(err, 'ошибка').replace(/^ошибка: /, '')}`);
      }
    }
    this.fortschritt.set('');
    this.upTitel.set('');
    await this.laden();
    this.meldung.set(fehler.length
      ? { text: `Загружено: ${ok}. Не удалось: ${fehler.join('; ')}`, fehler: true }
      : { text: `Загружено файлов: ${ok}` });
  }

  async loeschen(m: Medium): Promise<void> {
    if (!confirm(`Удалить «${m.titel || m.dateiname}» из архива?`)) return;
    try {
      await this.service.loeschen(m.id);
      this.offen.set(undefined);
      await this.laden();
    } catch (e) {
      this.meldung.set({ text: fehlerText(e, 'Не удалось удалить'), fehler: true });
    }
  }

  /** Im Vollbild zum vorherigen/nächsten Eintrag */
  blaettern(richtung: number): void {
    const liste = this.gefiltert();
    const i = liste.findIndex(m => m.id === this.offen()?.id);
    if (i >= 0) this.offen.set(liste[(i + richtung + liste.length) % liste.length]);
  }

  /** Liste neu laden (z.B. nachdem die Profilseite ein Zertifikat hochgeladen hat). */
  async laden(): Promise<void> {
    try {
      this.medien.set(await this.service.liste(this.personId()));
    } catch (e) {
      this.meldung.set({ text: fehlerText(e, 'Не удалось загрузить архив'), fehler: true });
    }
  }
}
