import { Injectable, computed, inject, signal } from '@angular/core';
import { FamilyService } from './family.service';
import { Person } from './person.model';

export interface Zweig {
  id: string;     // ID der Person, mit der der Zweig beginnt
  name: string;   // z.B. "Nilufar & Test"
  mitglieder: Set<string>;
}

/** Suche und Filter für den Stammbaum. Treffer werden im Baum hervorgehoben, der Rest abgeblendet. */
@Injectable({ providedIn: 'root' })
export class FilterService {
  private readonly family = inject(FamilyService);

  readonly suchtext = signal('');
  readonly jahrVon = signal<number | undefined>(undefined);
  readonly jahrBis = signal<number | undefined>(undefined);
  readonly zweigId = signal('');

  readonly aktiv = computed(
    () => !!this.suchtext().trim() || this.jahrVon() !== undefined || this.jahrBis() !== undefined
      || !!this.zweigId(),
  );

  /**
   * Familienzweige: Jedes Kind der Stamm-Eltern (Generation 2) bildet mit
   * seinem Partner und allen Nachkommen (inkl. deren Partnern) einen Zweig.
   */
  readonly zweige = computed<Zweig[]>(() => {
    const zweige: Zweig[] = [];
    for (const wurzel of this.family.wurzeln()) {
      for (const kind of this.family.kinderVon(wurzel)) {
        const mitglieder = new Set<string>();
        this.sammeln(kind, mitglieder);
        const partner = this.family.partnerVon(kind);
        zweige.push({
          id: kind.id,
          name: partner ? `${kind.vorname} & ${partner.vorname}` : `${kind.vorname} ${kind.nachname}`,
          mitglieder,
        });
      }
    }
    return zweige;
  });

  /** Alle Personen, die zu allen aktiven Filtern passen (sortiert nach Generation, dann Name). */
  readonly treffer = computed<Person[]>(() => {
    const woerter = normalisieren(this.suchtext()).split(/\s+/).filter(Boolean);
    const von = this.jahrVon();
    const bis = this.jahrBis();
    const zweig = this.zweige().find(z => z.id === this.zweigId());
    const gen = this.family.generationen();

    return this.family.personen()
      .filter(p => {
        if (woerter.length) {
          // Jedes Suchwort muss den Anfang eines Wortes treffen – im Namen ("туран" -> Туранова, aber "рано" nicht),
          // im Beruf ("врач" -> "главный врач") oder in den Навыки ("excel" -> "Excel, Word").
          const wortteile = suchWoerter(p);
          if (!woerter.every(w => wortteile.some(teil => teil.startsWith(w)))) return false;
        }
        if (von !== undefined || bis !== undefined) {
          const jahr = p.geburtsdatum ? Number(p.geburtsdatum.slice(0, 4)) : undefined;
          if (jahr === undefined) return false;
          if (von !== undefined && jahr < von) return false;
          if (bis !== undefined && jahr > bis) return false;
        }
        if (zweig && !zweig.mitglieder.has(p.id)) return false;
        return true;
      })
      .sort((a, b) => (gen.get(a.id) ?? 99) - (gen.get(b.id) ?? 99) || a.vorname.localeCompare(b.vorname));
  });

  readonly trefferIds = computed(() => new Set(this.treffer().map(p => p.id)));

  /** Für die Karten: true = hervorheben, false = abblenden, undefined = kein Filter aktiv. */
  istTreffer(id: string): boolean | undefined {
    return this.aktiv() ? this.trefferIds().has(id) : undefined;
  }

  zuruecksetzen(): void {
    this.suchtext.set('');
    this.jahrVon.set(undefined);
    this.jahrBis.set(undefined);
    this.zweigId.set('');
  }

  private sammeln(person: Person, mitglieder: Set<string>): void {
    if (mitglieder.has(person.id)) return;
    mitglieder.add(person.id);
    if (person.partnerId) mitglieder.add(person.partnerId);
    for (const kind of this.family.kinderVon(person)) this.sammeln(kind, mitglieder);
  }
}

/** Alle Wörter, über die eine Person gefunden wird: Name, Beruf und Навыки. */
function suchWoerter(p: Person): string[] {
  const text = [p.vorname, p.nachname, p.beruf ?? '', ...(p.profil?.faehigkeiten ?? [])].join(' ');
  return normalisieren(text).split(/[^\p{L}\p{N}+#]+/u).filter(Boolean);
}

/** Kleinbuchstaben, ё -> е, damit die Suche toleranter ist. */
function normalisieren(text: string): string {
  return text.toLowerCase().replace(/ё/g, 'е').trim();
}
