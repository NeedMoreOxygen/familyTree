import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Observable, firstValueFrom } from 'rxjs';
import { kinderSortieren } from './person-utils';
import { Person, PersonDaten } from './person.model';
import { fehlerText } from '../../fehler-text';
import { findeAehnliche, findeDuplikat } from './regeln';
import { AuthService } from '../../auth/auth.service';

/** Alter Speicherort (vor der Datenbank) – nur noch für die einmalige Übernahme. */
const ALTER_SPEICHER_KEY = 'familyBaum.personen';

export type Speicherstatus = 'laden' | 'speichert' | 'gespeichert' | 'fehler';

/**
 * Hält den Stammbaum im Speicher (Signals) und speichert jede Änderung sofort in der Datenbank.
 * Änderungen werden zuerst lokal angezeigt und dann der Reihe nach an den Server geschickt.
 */
@Injectable({ providedIn: 'root' })
export class FamilyService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly personen = signal<Person[]>([]);
  readonly geladen = signal(false);
  /** Wird bei jedem vollständigen Laden erhöht (z.B. nach Import) – der Baum passt sich dann neu ein. */
  readonly ladeVersion = signal(0);
  /** Diese Person im Baum heranzoomen und kurz hervorheben (z.B. nach dem Bearbeiten). Neues Objekt = erneut zeigen. */
  readonly imBaumZeigen = signal<{ id: string } | undefined>(undefined);
  readonly fehler = signal<string | undefined>(undefined);
  private readonly offeneAnfragen = signal(0);
  /** Anfragen nacheinander ausführen, damit die Reihenfolge stimmt. */
  private warteschlange: Promise<unknown> = Promise.resolve();

  readonly status = computed<Speicherstatus>(() => {
    if (this.fehler()) return 'fehler';
    if (!this.geladen()) return 'laden';
    return this.offeneAnfragen() > 0 ? 'speichert' : 'gespeichert';
  });

  /** Im Seitenpanel geöffnete Person: undefined = Panel zu, null = neue Person anlegen. */
  readonly ausgewaehltId = signal<string | null | undefined>(undefined);
  /** true, solange im Panel ein Formular mit ungespeicherten Änderungen offen ist. */
  readonly ungespeichert = signal(false);

  /** Start-Personen des Baums: ohne Eltern und nicht "eingeheiratet". */
  readonly wurzeln = computed(() => {
    const alle = this.personen();
    return alle.filter((p, index) => {
      if (p.elternIds.length > 0) return false;
      const partner = p.partnerId ? alle.find(x => x.id === p.partnerId) : undefined;
      if (!partner) return true;
      // Partner stammt aus dem Baum -> p ist eingeheiratet und wird neben dem Partner gezeigt.
      if (partner.elternIds.length > 0) return false;
      // Beide ohne Eltern: nur einer von beiden ist Wurzel.
      return index < alle.indexOf(partner);
    });
  });

  /** Generation jeder Person: Wurzeln = 1, Partner = gleiche Generation, Kinder = +1. */
  readonly generationen = computed(() => {
    const map = new Map<string, number>();
    const besuchen = (p: Person, gen: number) => {
      if (map.has(p.id)) return;
      map.set(p.id, gen);
      const partner = this.partnerVon(p);
      if (partner && !map.has(partner.id)) map.set(partner.id, gen);
      for (const kind of this.kinderVon(p)) besuchen(kind, gen + 1);
    };
    for (const wurzel of this.wurzeln()) besuchen(wurzel, 1);
    return map;
  });

  readonly anzahlGenerationen = computed(() => Math.max(0, ...this.generationen().values()));

  constructor() {
    if (!this.isBrowser) return;
    void this.neuLaden();
    // Warnen, wenn die Seite geschlossen wird, während noch gespeichert wird
    window.addEventListener('beforeunload', e => {
      if (this.offeneAnfragen() > 0 || this.ungespeichert()) e.preventDefault();
    });
  }

  /**
   * Person im Panel öffnen (undefined = schließen, null = neue Person).
   * Fragt nach, wenn dabei ungespeicherte Eingaben verloren gingen.
   */
  auswaehlen(id: string | null | undefined): boolean {
    if (id === this.ausgewaehltId()) return true;
    if (this.ungespeichert() && !confirm('Есть несохранённые изменения. Закрыть без сохранения?')) return false;
    this.ungespeichert.set(false);
    this.ausgewaehltId.set(id);
    return true;
  }

  /** Sicher doppelt (gleicher Name + gleiches Geburtsdatum). */
  duplikat(daten: PersonDaten, ohneId?: string): Person | undefined {
    return findeDuplikat(daten, this.personen(), ohneId);
  }

  /** Vielleicht doppelt (gleicher Name, Geburtsdatum fehlt bei einer der beiden). */
  aehnliche(daten: PersonDaten, ohneId?: string): Person[] {
    return findeAehnliche(daten, this.personen(), ohneId);
  }

  /**
   * Alle Personen aus der Datenbank laden (auch nach Import/Wiederherstellung).
   * einpassen = false: nur Daten auffrischen (z.B. nach dem Speichern), die Ansicht des Baums bleibt.
   */
  async neuLaden(einpassen = true): Promise<void> {
    try {
      const personen = await firstValueFrom(this.http.get<Person[]>('/api/personen'));
      this.personen.set(personen);
      this.geladen.set(true);
      if (einpassen) this.ladeVersion.update(v => v + 1);
      this.fehler.set(undefined);
      if (this.ausgewaehltId() && !this.finde(this.ausgewaehltId()!)) this.ausgewaehltId.set(undefined);
    } catch (e) {
      this.fehler.set(fehlerText(e, 'Не удалось загрузить данные'));
    }
  }

  finde(id: string | undefined): Person | undefined {
    return id ? this.personen().find(p => p.id === id) : undefined;
  }

  partnerVon(person: Person): Person | undefined {
    return this.finde(person.partnerId);
  }

  /** Kinder der Person bzw. des Paares, von links nach rechts (gewählte Nummer, sonst Geburtsdatum). */
  kinderVon(person: Person): Person[] {
    const elternIds = [person.id, person.partnerId].filter(Boolean);
    return kinderSortieren(this.personen().filter(p => p.elternIds.some(id => elternIds.includes(id))));
  }

  /** Reihenfolge der Kinder speichern: kinderIds[0] steht ganz links und bekommt die Nummer 1. */
  kinderReihenfolgeSetzen(elternteil: Person, kinderIds: string[]): void {
    const nummer = new Map(kinderIds.map((id, i) => [id, i + 1]));
    this.personen.update(liste => liste.map(p => (nummer.has(p.id) ? { ...p, reihenfolge: nummer.get(p.id) } : p)));
    this.speichern(() => this.http.put(`/api/personen/${elternteil.id}/kinder-reihenfolge`, { kinderIds }));
  }

  /**
   * Daten einer Person ersetzen (nicht nur ergänzen): Felder, die in `daten` fehlen, wurden geleert –
   * z.B. "verstorben" abgewählt oder Sterbedatum gelöscht. So stimmt die Anzeige sofort.
   * Danach neu laden, damit die Anzeige genau dem Server entspricht.
   */
  aktualisieren(id: string, daten: PersonDaten): void {
    this.personen.update(liste => liste.map(p => (p.id === id ? this.ersetzt(p, daten) : p)));
    this.speichern(() => this.http.put(`/api/personen/${id}`, daten), true);
  }

  /** Neue Daten einer Person; Beziehungen, Kinder-Nummer und (falls nicht mitgeschickt) die Adresse bleiben. */
  private ersetzt(p: Person, daten: PersonDaten): Person {
    return {
      ...daten,
      ...this.stempel(),
      id: p.id, partnerId: p.partnerId, elternIds: p.elternIds, reihenfolge: p.reihenfolge,
      ...('adresse' in daten ? {} : { adresse: p.adresse, adresseOeffentlich: p.adresseOeffentlich }),
    };
  }

  /**
   * Eigene Daten ändern (verknüpfter Benutzer). Geburtsdatum, Geschlecht und Tod
   * werden nicht übernommen – das prüft auch der Server. Die eigene Adresse darf geändert werden.
   */
  eigeneDatenAktualisieren(id: string, daten: PersonDaten): void {
    this.personen.update(liste => liste.map(p => (p.id === id
      ? { ...this.ersetzt(p, daten), geschlecht: p.geschlecht, geburtsdatum: p.geburtsdatum, verstorben: p.verstorben,
          sterbedatum: p.sterbedatum, profil: { ...daten.profil, sterbeort: p.profil?.sterbeort } }
      : p)));
    this.speichern(() => this.http.put('/api/ich/person', daten), true);
  }

  /** Vater/Mutter mit vorhandenen Profilen verknüpfen (null = keine Verknüpfung). Danach neu laden. */
  elternSetzen(id: string, vaterId: string | null, mutterId: string | null): void {
    this.speichern(() => this.http.put(`/api/personen/${id}/eltern`, { vaterId, mutterId }), true);
  }

  /** Ehe mit vorhandener Person verknüpfen oder lösen (null). Danach neu laden. */
  eheSetzen(id: string, partnerId: string | null): void {
    this.speichern(() => this.http.put(`/api/personen/${id}/ehe`, { partnerId }), true);
  }

  /** Neues Profilbild hochladen. Gibt die neue Foto-Adresse zurück. */
  async profilbildHochladen(id: string, datei: File): Promise<string> {
    const medium = await firstValueFrom(this.http.post<{ url: string }>(`/api/personen/${id}/foto`, datei, {
      headers: { 'X-Dateiname': encodeURIComponent(datei.name), 'Content-Type': datei.type || 'application/octet-stream' },
    }));
    await this.neuLaden(false);
    return medium.url;
  }

  /** Neue Person ohne Verwandte (z.B. erste Person in einem leeren Baum). */
  personHinzufuegen(daten: PersonDaten): Person {
    const neu: Person = { ...daten, ...this.stempel(), id: this.neueId(), elternIds: [] };
    this.personen.update(liste => [...liste, neu]);
    this.speichern(() => this.http.post('/api/personen', neu));
    return neu;
  }

  kindHinzufuegen(elternteil: Person, daten: PersonDaten): Person {
    const elternIds = [elternteil.id, elternteil.partnerId].filter((id): id is string => !!id);
    const kind: Person = { ...daten, ...this.stempel(), id: this.neueId(), elternIds };
    this.personen.update(liste => [...liste, kind]);
    this.speichern(() => this.http.post('/api/personen', kind));
    return kind;
  }

  partnerHinzufuegen(person: Person, daten: PersonDaten): Person {
    const partner: Person = { ...daten, ...this.stempel(), id: this.neueId(), partnerId: person.id, elternIds: [] };
    this.personen.update(liste => [
      ...liste.map(p => (p.id === person.id ? { ...p, partnerId: partner.id } : p)),
      partner,
    ]);
    this.speichern(() => this.http.post(`/api/personen/${person.id}/partner`, partner));
    return partner;
  }

  /** Löscht eine Person und entfernt alle Verweise auf sie. */
  loeschen(id: string): void {
    if (this.ausgewaehltId() === id) this.ausgewaehltId.set(undefined);
    this.personen.update(liste =>
      liste
        .filter(p => p.id !== id)
        .map(p => ({
          ...p,
          partnerId: p.partnerId === id ? undefined : p.partnerId,
          elternIds: p.elternIds.filter(e => e !== id),
        })),
    );
    this.speichern(() => this.http.delete(`/api/personen/${id}`));
  }

  // ===== Übernahme alter Browser-Daten (vor der Datenbank gespeichert) =====

  alteBrowserDaten(): Person[] | undefined {
    if (!this.isBrowser) return undefined;
    try {
      const daten = JSON.parse(localStorage.getItem(ALTER_SPEICHER_KEY) ?? 'null');
      return Array.isArray(daten) && daten.length ? daten : undefined;
    } catch {
      return undefined;
    }
  }

  alteBrowserDatenEntfernen(): void {
    if (this.isBrowser) localStorage.removeItem(ALTER_SPEICHER_KEY);
  }

  // ===== intern =====

  /** Anfrage in die Warteschlange stellen; bei Fehler Meldung zeigen und Serverstand neu laden. */
  private speichern(anfrage: () => Observable<unknown>, danachNeuLaden = false): void {
    this.offeneAnfragen.update(n => n + 1);
    this.warteschlange = this.warteschlange
      .then(() => firstValueFrom(anfrage()))
      .then(async () => {
        this.fehler.set(undefined);
        if (danachNeuLaden) await this.neuLaden(false);
      })
      .catch(async e => {
        await this.neuLaden(false);
        this.fehler.set(fehlerText(e, 'Изменение не сохранено'));
      })
      .finally(() => this.offeneAnfragen.update(n => n - 1));
  }

  /** "Geändert von/am" sofort anzeigen – der Server speichert dieselben Angaben. */
  private stempel(): Pick<Person, 'geaendertAm' | 'geaendertVon'> {
    return { geaendertAm: new Date().toISOString(), geaendertVon: this.auth.benutzer()?.anzeigename };
  }

  private neueId(): string {
    return crypto.randomUUID();
  }
}
