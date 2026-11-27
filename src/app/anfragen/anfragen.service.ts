import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { Anfrage } from './anfrage.model';

const PRUEF_INTERVALL_MS = 60_000;

/** Anfragen/Benachrichtigungen für den Administrator. */
@Injectable({ providedIn: 'root' })
export class AnfragenService {
  private readonly http = inject(HttpClient);

  /** Anzahl offener Anfragen (Zähler an der Glocke) */
  readonly offen = signal(0);
  private timer?: ReturnType<typeof setInterval>;

  /** Zähler laden und regelmäßig aktualisieren. */
  beobachten(destroyRef: DestroyRef): void {
    void this.anzahlLaden();
    clearInterval(this.timer);
    this.timer = setInterval(() => void this.anzahlLaden(), PRUEF_INTERVALL_MS);
    destroyRef.onDestroy(() => clearInterval(this.timer));
  }

  async anzahlLaden(): Promise<void> {
    try {
      this.offen.set((await firstValueFrom(this.http.get<{ offen: number }>('/api/anfragen/anzahl'))).offen);
    } catch { /* still: nächster Versuch beim nächsten Intervall */ }
  }

  async liste(): Promise<Anfrage[]> {
    const liste = await firstValueFrom(this.http.get<Anfrage[]>('/api/anfragen'));
    this.offen.set(liste.filter(a => a.status === 'offen').length);
    return liste;
  }

  bestaetigen(id: number): Promise<Anfrage> {
    return firstValueFrom(this.http.post<Anfrage>(`/api/anfragen/${id}/bestaetigen`, {}));
  }

  ablehnen(id: number, grund: string): Promise<Anfrage> {
    return firstValueFrom(this.http.post<Anfrage>(`/api/anfragen/${id}/ablehnen`, { grund }));
  }

  erledigt(id: number, antwort: string): Promise<Anfrage> {
    return firstValueFrom(this.http.post<Anfrage>(`/api/anfragen/${id}/erledigt`, { antwort }));
  }

  /** Benutzer direkt mit einer Person verknüpfen (ohne Anfrage). */
  verknuepfungSetzen(benutzerId: number, personId: string): Promise<unknown> {
    return firstValueFrom(this.http.put(`/api/benutzer/${benutzerId}/person`, { personId }));
  }

  verknuepfungLoesen(benutzerId: number): Promise<unknown> {
    return firstValueFrom(this.http.delete(`/api/benutzer/${benutzerId}/person`));
  }
}
