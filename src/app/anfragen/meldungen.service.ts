import { Injectable, computed, inject, signal } from '@angular/core';
import { FamilyService } from '../features/family-tree/family.service';
import { anstehendeEreignisse, ereignisText } from '../features/family-tree/ereignisse';
import { jahreWort } from '../features/family-tree/person-utils';
import { AuthService } from '../auth/auth.service';
import { VerknuepfungService } from './verknuepfung.service';
import { Anfrage } from './anfrage.model';

export type MeldungsArt = 'geburtstag' | 'gedenktag' | 'antwort-ok' | 'antwort-nein';

/** Eine Benachrichtigung für den angemeldeten Benutzer. */
export interface Meldung {
  id: string;
  art: MeldungsArt;
  text: string;
  personId?: string;
  /** Sortierung: kleiner = weiter oben */
  rang: number;
}

/** Antworten des Admins so lange anzeigen */
const ANTWORT_TAGE = 30;
/** Geburtstage/Gedenktage so weit im Voraus */
export const VORSCHAU_TAGE = 7;

/**
 * Benachrichtigungen für alle Benutzer: Geburtstage, Gedenktage und Antworten auf eigene Anfragen.
 * "Gelesen" wird pro Benutzer im Browser gemerkt.
 */
@Injectable({ providedIn: 'root' })
export class MeldungenService {
  private readonly family = inject(FamilyService);
  private readonly auth = inject(AuthService);
  private readonly verknuepfung = inject(VerknuepfungService);

  private readonly heute = signal(new Date());
  private readonly gelesen = signal<Set<string>>(new Set());

  readonly meldungen = computed<Meldung[]>(() => {
    const antworten = this.verknuepfung.anfragen()
      .filter(a => a.status !== 'offen' && a.bearbeitetAm && alterInTagen(a.bearbeitetAm, this.heute()) <= ANTWORT_TAGE)
      .map(antwortMeldung);
    const ich = this.verknuepfung.personId();
    const ereignisse = anstehendeEreignisse(this.family.personen(), this.heute(), VORSCHAU_TAGE)
      .map(e => {
        // Eigener Geburtstag heute: persönlich gratulieren
        const text = e.art === 'geburtstag' && e.inTagen === 0 && e.personId === ich
          ? `С днём рождения, ${e.name.split(' ')[0]}! Сегодня вам ${e.jahre} ${jahreWort(e.jahre)} 🎉`
          : ereignisText(e);
        return { id: e.id, art: e.art, text, personId: e.personId, rang: e.inTagen } as Meldung;
      });
    return [...antworten, ...ereignisse];
  });

  readonly ungelesen = computed(() => this.meldungen().filter(m => !this.gelesen().has(m.id)).length);

  /** Beim Start der Seite: gelesene Meldungen dieses Benutzers laden. */
  starten(): void {
    this.heute.set(new Date());
    try {
      this.gelesen.set(new Set(JSON.parse(localStorage.getItem(this.key()) ?? '[]')));
    } catch {
      this.gelesen.set(new Set());
    }
  }

  istNeu(id: string): boolean {
    return !this.gelesen().has(id);
  }

  /** Alle aktuellen Meldungen als gelesen markieren. */
  alleGelesen(): void {
    const ids = new Set([...this.gelesen(), ...this.meldungen().map(m => m.id)]);
    const liste = [...ids].slice(-300); // nicht unbegrenzt wachsen lassen
    this.gelesen.set(new Set(liste));
    localStorage.setItem(this.key(), JSON.stringify(liste));
  }

  private key(): string {
    return `familyBaum.gelesen.${this.auth.benutzer()?.id ?? 0}`;
  }
}

function antwortMeldung(a: Anfrage): Meldung {
  const id = `antwort-${a.id}`;
  const antwort = a.antwort ? `: «${a.antwort}»` : '';
  if (a.art === 'verknuepfung') {
    return a.status === 'bestaetigt'
      ? { id, art: 'antwort-ok', personId: a.personId, rang: -1,
          text: `Администратор подтвердил: это вы — ${a.personName}. Теперь вы можете изменять свои данные.` }
      : { id, art: 'antwort-nein', rang: -1, text: `Запрос «Это я — ${a.personName ?? '…'}» отклонён${antwort}` };
  }
  return a.status === 'erledigt'
    ? { id, art: 'antwort-ok', rang: -1, text: `Администратор ответил на ваше сообщение${antwort || '.'}` }
    : { id, art: 'antwort-nein', rang: -1, text: `Ваше сообщение администратору отклонено${antwort}` };
}

function alterInTagen(iso: string, heute: Date): number {
  return (heute.getTime() - new Date(iso).getTime()) / 86_400_000;
}
