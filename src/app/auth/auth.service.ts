import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

export type Rolle = 'admin' | 'bearbeiter' | 'leser';

export interface Benutzer {
  id: number;
  benutzername: string;
  anzeigename: string;
  rolle: Rolle;
  erstelltAm?: string;
  letzterLogin?: string;
  gesperrt?: boolean;
  sitzungen?: number;
  personId?: string;
  personName?: string;
}

export const ROLLEN_TEXT: Record<Rolle, string> = {
  admin: 'Администратор',
  bearbeiter: 'Редактор',
  leser: 'Только просмотр',
};

/** Anmeldung und Rechte des aktuellen Benutzers. Die eigentliche Prüfung macht immer der Server. */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);

  readonly benutzer = signal<Benutzer | null>(null);
  /** false = noch kein Benutzer angelegt -> Ersteinrichtung zeigen */
  readonly eingerichtet = signal(true);
  /** Vor der Ersteinrichtung: Server verlangt einen Einrichtungscode (FAMILY_EINRICHTUNGSCODE) */
  readonly codeNoetig = signal(false);
  private geprueft = false;

  readonly darfBearbeiten = computed(() => ['admin', 'bearbeiter'].includes(this.benutzer()?.rolle ?? ''));
  readonly istAdmin = computed(() => this.benutzer()?.rolle === 'admin');

  /** Status einmal vom Server holen (für die Routen-Wächter). */
  async pruefen(erneut = false): Promise<Benutzer | null> {
    if (this.geprueft && !erneut) return this.benutzer();
    const status = await firstValueFrom(
      this.http.get<{ eingerichtet: boolean; benutzer: Benutzer | null; codeNoetig?: boolean }>('/api/auth/status'),
    );
    this.eingerichtet.set(status.eingerichtet);
    this.codeNoetig.set(!!status.codeNoetig);
    this.benutzer.set(status.benutzer);
    this.geprueft = true;
    return status.benutzer;
  }

  async anmelden(benutzername: string, passwort: string): Promise<void> {
    const r = await firstValueFrom(this.http.post<{ benutzer: Benutzer }>('/api/auth/anmelden', { benutzername, passwort }));
    this.benutzer.set(r.benutzer);
  }

  async einrichten(benutzername: string, anzeigename: string, passwort: string, code = ''): Promise<void> {
    const r = await firstValueFrom(
      this.http.post<{ benutzer: Benutzer }>('/api/auth/einrichten', { benutzername, anzeigename, passwort, code }),
    );
    this.eingerichtet.set(true);
    this.benutzer.set(r.benutzer);
  }

  /**
   * Abmelden und Seite neu laden, damit keine Daten im Speicher bleiben.
   * location.replace: Die Baum-Seite wird im Verlauf ersetzt, der Zurück-Knopf führt nicht mehr dorthin.
   */
  async abmelden(): Promise<void> {
    this.benutzer.set(null);
    this.geprueft = false;
    try {
      await firstValueFrom(this.http.post('/api/auth/abmelden', {}));
    } catch {
      // Auch wenn der Server nicht antwortet: zur Anmeldeseite. Dort wird der Status neu geprüft.
    }
    location.replace('/login');
  }

  passwortAendern(alt: string, neu: string): Promise<unknown> {
    return firstValueFrom(this.http.post('/api/auth/passwort', { alt, neu }));
  }
}
