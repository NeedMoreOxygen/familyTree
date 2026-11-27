import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { Anfrage } from './anfrage.model';

const PRUEF_INTERVALL_MS = 60_000;

/**
 * Verknüpfung des angemeldeten Benutzers mit "seiner" Person im Baum.
 * Erst nach Bestätigung durch den Administrator darf er seine eigenen Daten ändern.
 */
@Injectable({ providedIn: 'root' })
export class VerknuepfungService {
  private readonly http = inject(HttpClient);

  /** Bestätigte eigene Person (null = noch keine) */
  readonly personId = signal<string | null>(null);
  /** Eigene Anfragen, neueste zuerst */
  readonly anfragen = signal<Anfrage[]>([]);
  /** Personen, die schon mit anderen Benutzern verknüpft sind */
  readonly vergeben = signal<Set<string>>(new Set());
  readonly geladen = signal(false);

  readonly offeneVerknuepfung = computed(() => this.anfragen().find(a => a.art === 'verknuepfung' && a.status === 'offen'));
  readonly offeneAufnahme = computed(() => this.anfragen().find(a => a.art === 'aufnahme' && a.status === 'offen'));
  /** Neueste abgeschlossene Anfrage (für Hinweise wie "bestätigt"/"abgelehnt") */
  readonly letzteBearbeitete = computed(() => this.anfragen().find(a => a.status !== 'offen'));
  /** Darf "Это я" wählen: noch nicht verknüpft und keine offene Anfrage */
  readonly darfAnfragen = computed(() => this.geladen() && !this.personId() && !this.offeneVerknuepfung());

  private timer?: ReturnType<typeof setInterval>;

  async laden(): Promise<void> {
    const r = await firstValueFrom(
      this.http.get<{ personId: string | null; anfragen: Anfrage[]; vergeben: string[] }>('/api/ich/verknuepfung'),
    );
    this.personId.set(r.personId);
    this.anfragen.set(r.anfragen);
    this.vergeben.set(new Set(r.vergeben));
    this.geladen.set(true);
  }

  /** Solange eine Anfrage offen ist, regelmäßig nach der Antwort des Admins schauen. */
  beobachten(destroyRef: DestroyRef): void {
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (this.offeneVerknuepfung() || this.offeneAufnahme()) void this.laden().catch(() => {});
    }, PRUEF_INTERVALL_MS);
    destroyRef.onDestroy(() => clearInterval(this.timer));
  }

  async dasBinIch(personId: string): Promise<Anfrage> {
    const a = await firstValueFrom(this.http.post<Anfrage>('/api/ich/verknuepfung', { personId }));
    await this.laden();
    return a;
  }

  async nichtImBaum(nachricht: string): Promise<void> {
    await firstValueFrom(this.http.post('/api/ich/aufnahme', { nachricht }));
    await this.laden();
  }

  async zurueckziehen(id: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/ich/anfragen/${id}`));
    await this.laden();
  }
}
