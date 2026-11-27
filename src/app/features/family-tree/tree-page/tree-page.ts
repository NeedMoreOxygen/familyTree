import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { FamilyService } from '../family.service';
import { Person } from '../person.model';
import { TreeNode } from '../tree-node/tree-node';
import { PersonPanel } from '../person-panel/person-panel';
import { ZoomFlaeche } from '../zoom-flaeche/zoom-flaeche';
import { FilterLeiste } from '../filter-leiste/filter-leiste';
import { FilterService } from '../filter.service';
import { lebensjahre, initialen, istVerstorben } from '../person-utils';
import { berufSymbol } from '../berufe';
import { DatenDialog } from '../daten-dialog/daten-dialog';
import { Linien } from '../linien/linien';
import { HilfeDialog } from '../hilfe-dialog/hilfe-dialog';
import { KontoDialog } from '../../../auth/konto-dialog/konto-dialog';
import { AuthService } from '../../../auth/auth.service';
import { BenutzerMenue } from '../../../auth/benutzer-menue/benutzer-menue';
import { VerknuepfungService } from '../../../anfragen/verknuepfung.service';
import { AnfragenService } from '../../../anfragen/anfragen.service';
import { MeldungenService } from '../../../anfragen/meldungen.service';
import { FindeMichDialog } from '../../../anfragen/finde-mich-dialog/finde-mich-dialog';
import { BenachrichtigungenDialog } from '../../../anfragen/benachrichtigungen-dialog/benachrichtigungen-dialog';

/** Hinweis oben für den angemeldeten Benutzer (z.B. "Найдите себя в дереве") */
interface Hinweis {
  schluessel: string;
  art: 'info' | 'warten' | 'ok' | 'fehler';
  text: string;
  knopf?: { text: string; aktion: () => void };
}

/** Druckbereich in Pixeln (A4 quer abzüglich Rand und Überschrift). */
const DRUCK_BREITE = 1040;
const DRUCK_HOEHE = 640;

@Component({
  selector: 'app-tree-page',
  imports: [TreeNode, PersonPanel, ZoomFlaeche, FilterLeiste, DatenDialog, Linien, HilfeDialog, KontoDialog, BenutzerMenue, FindeMichDialog, BenachrichtigungenDialog],
  templateUrl: './tree-page.html',
  styleUrl: './tree-page.css',
})
export class TreePage {
  protected readonly family = inject(FamilyService);
  protected readonly filter = inject(FilterService);
  protected readonly initialen = initialen;
  protected readonly istVerstorben = istVerstorben;
  protected readonly listeOffen = signal(true);
  protected readonly datenOffen = signal(false);
  protected readonly hilfeOffen = signal(false);
  protected readonly kontoOffen = signal(false);
  protected readonly auth = inject(AuthService);
  protected readonly verknuepfung = inject(VerknuepfungService);
  protected readonly anfragen = inject(AnfragenService);
  protected readonly meldungen = inject(MeldungenService);
  /** Zahl an der Glocke: ungelesene Meldungen + (Admin) offene Anfragen */
  protected readonly glockenZahl = computed(() =>
    this.meldungen.ungelesen() + (this.auth.istAdmin() ? this.anfragen.offen() : 0));
  protected readonly findeMichOffen = signal(false);
  protected readonly benachrichtigungenOffen = signal(false);
  /** Weggeklickte Hinweise (pro Benutzer im Browser gemerkt) */
  private readonly ausgeblendet = signal<string[]>([]);
  protected readonly statusText = computed(() => ({
    laden: 'Загрузка…',
    speichert: 'Сохранение…',
    gespeichert: 'Все изменения сохранены',
    fehler: 'Ошибка сохранения',
  })[this.family.status()]);
  private readonly injector = inject(Injector);
  private readonly flaeche = viewChild.required(ZoomFlaeche);
  private readonly flaecheEl = viewChild.required(ZoomFlaeche, { read: ElementRef });

  protected readonly panelOffen = computed(() => this.family.ausgewaehltId() !== undefined);
  protected readonly generationen = computed(() =>
    Array.from({ length: this.family.anzahlGenerationen() }, (_, i) => i + 1),
  );
  protected readonly aktiveGeneration = signal<number | undefined>(undefined);
  protected readonly zoomProzent = computed(() => Math.round(this.flaeche().skala() * 100));

  /** Passender Hinweis zum Stand "Это я" – oder keiner. */
  protected readonly hinweis = computed<Hinweis | undefined>(() => {
    const v = this.verknuepfung;
    if (!v.geladen()) return undefined;
    const ich = v.personId();
    const offen = v.offeneVerknuepfung();
    const letzte = v.letzteBearbeitete();
    let h: Hinweis | undefined;
    if (offen) {
      h = { schluessel: `warten-${offen.id}`, art: 'warten',
            text: `⏳ Ваш запрос «Это я — ${offen.personName}» ожидает подтверждения администратора.` };
    } else if (ich && letzte?.art === 'verknuepfung' && letzte.status === 'bestaetigt') {
      h = { schluessel: `ok-${letzte.id}`, art: 'ok',
            text: `✓ Администратор подтвердил: это вы — ${letzte.personName}. Теперь вы можете изменять свои данные.`,
            knopf: { text: 'Моя карточка', aktion: () => this.family.auswaehlen(ich) } };
    } else if (!ich && letzte?.status === 'abgelehnt') {
      h = { schluessel: `abgelehnt-${letzte.id}`, art: 'fehler',
            text: `Администратор отклонил запрос${letzte.antwort ? ': «' + letzte.antwort + '»' : ''}.`,
            knopf: { text: 'Найти себя', aktion: () => this.findeMichOffen.set(true) } };
    } else if (!ich && letzte?.art === 'aufnahme' && letzte.status === 'erledigt') {
      h = { schluessel: `erledigt-${letzte.id}`, art: 'ok',
            text: `Администратор ответил${letzte.antwort ? ': «' + letzte.antwort + '»' : ' на ваше сообщение'}.`,
            knopf: { text: 'Найти себя', aktion: () => this.findeMichOffen.set(true) } };
    } else if (!ich && !v.offeneAufnahme()) {
      h = { schluessel: 'finden', art: 'info',
            text: 'Найдите себя в дереве — после подтверждения администратором вы сможете изменять свои данные.',
            knopf: { text: 'Найти себя', aktion: () => this.findeMichOffen.set(true) } };
    }
    return h && !this.ausgeblendet().includes(h.schluessel) ? h : undefined;
  });

  constructor() {
    // Eigene Verknüpfung laden; Admin: Zähler für Benachrichtigungen
    const destroyRef = inject(DestroyRef);
    this.ausgeblendet.set(this.ausgeblendetLesen());
    void this.verknuepfung.laden().catch(() => {});
    this.verknuepfung.beobachten(destroyRef);
    this.meldungen.starten();
    if (this.auth.istAdmin()) this.anfragen.beobachten(destroyRef);

    // iPhone: Ist die Seite noch von einem Eingabefeld hineingezoomt, Zoom zurücksetzen –
    // auf dem Baum könnte man sonst nicht mehr herauszoomen (die Seite wirkt eingefroren).
    afterNextRender(() => browserZoomZuruecksetzen());

    // Nach dem Laden (Start, Import, Wiederherstellung) den ganzen Baum einpassen –
    // außer es soll gerade eine bestimmte Person gezeigt werden.
    effect(() => {
      if (!this.family.ladeVersion()) return;
      afterNextRender(() => {
        if (!untracked(this.family.imBaumZeigen)) this.flaeche().allesZeigen(false);
      }, { injector: this.injector });
    });

    // Person im Baum heranzoomen und kurz aufleuchten lassen (nach dem Bearbeiten, Schließen des Panels …)
    effect(() => {
      const ziel = this.family.imBaumZeigen();
      if (!ziel || !this.family.geladen()) return;
      afterNextRender(() => {
        // erst im nächsten Frame: dann sind Linien und Größen (Panel zu) fertig berechnet
        requestAnimationFrame(() => {
          this.karteZeigen(ziel.id);
          untracked(() => this.family.imBaumZeigen.set(undefined));
        });
      }, { injector: this.injector });
    });

    // Beim Wechsel des Familienzweigs den Zweig automatisch einpassen.
    effect(() => {
      if (!this.filter.zweigId()) return;
      afterNextRender(() => this.trefferZeigen(), { injector: this.injector });
    });

    // Ausgewählte Person (auch über das Panel gewählt) in den sichtbaren Bereich holen.
    effect(() => {
      const id = this.family.ausgewaehltId();
      if (!id) return;
      this.aktiveGeneration.set(this.family.generationen().get(id));
      // Erst nach dem Rendern: das Panel macht den Baumbereich schmaler.
      afterNextRender(() => {
        const karte = this.karten(`[data-person-id="${id}"]`)[0];
        if (karte) this.flaeche().sichtbarMachen(karte);
      }, { injector: this.injector });
    });
  }

  hinweisAusblenden(schluessel: string): void {
    this.ausgeblendet.update(l => [...l.slice(-20), schluessel]);
    localStorage.setItem(this.hinweisKey(), JSON.stringify(this.ausgeblendet()));
  }

  /** Aus einem Dialog heraus eine Person im Baum zeigen. */
  personZeigen(id: string): void {
    this.findeMichOffen.set(false);
    this.benachrichtigungenOffen.set(false);
    this.family.auswaehlen(id);
  }

  benachrichtigungenSchliessen(): void {
    this.benachrichtigungenOffen.set(false);
    void this.anfragen.anzahlLaden();
    void this.verknuepfung.laden().catch(() => {}); // eigener Status des Admins kann sich geändert haben
  }

  findeMichSchliessen(): void {
    this.findeMichOffen.set(false);
  }

  private hinweisKey(): string {
    return `familyBaum.hinweise.${this.auth.benutzer()?.id ?? 0}`;
  }

  private ausgeblendetLesen(): string[] {
    try {
      return JSON.parse(localStorage.getItem(this.hinweisKey()) ?? '[]');
    } catch {
      return [];
    }
  }

  oeffnen(person: Person): void {
    this.family.auswaehlen(person.id);
  }

  neuePerson(): void {
    this.family.auswaehlen(null);
  }

  /** Panel schließen und die Person danach im Baum zeigen. */
  schliessen(): void {
    const id = this.family.ausgewaehltId();
    if (!this.family.auswaehlen(undefined)) return;
    if (id) this.family.imBaumZeigen.set({ id });
  }

  /** Karte einer Person gut lesbar in die Mitte holen und kurz hervorheben. */
  private karteZeigen(id: string): void {
    const karte = this.karten(`[data-person-id="${id}"]`)[0];
    if (!karte) return;
    this.flaeche().elementeZeigen([karte], 1);
    this.aktiveGeneration.set(this.family.generationen().get(id));
    karte.classList.remove('hervorgehoben');
    void (karte as HTMLElement).offsetWidth; // Animation neu starten
    karte.classList.add('hervorgehoben');
    setTimeout(() => karte.classList.remove('hervorgehoben'), 2600);
  }

  /** Ganzen Baum drucken bzw. als PDF speichern (im Druckdialog "Als PDF speichern"). */
  drucken(): void {
    this.datenOffen.set(false);
    const zuruecksetzen = this.flaeche().fuerDruckEinpassen(DRUCK_BREITE, DRUCK_HOEHE);
    // Erst drucken, wenn die neue Ansicht gerendert ist
    afterNextRender(() => {
      window.print();
      zuruecksetzen();
    }, { injector: this.injector });
  }

  // ===== Generationen =====
  zuGeneration(gen: number): void {
    if (gen < 1 || gen > this.family.anzahlGenerationen()) return;
    this.aktiveGeneration.set(gen);
    this.flaeche().elementeZeigen(this.karten(`[data-generation="${gen}"]`));
  }

  // ===== Suche / Filter =====
  trefferZeigen(): void {
    const ids = this.filter.trefferIds();
    const karten = this.karten('').filter(k => ids.has(k.getAttribute('data-person-id') ?? ''));
    this.flaeche().elementeZeigen(karten);
  }

  /** z.B. "* 2002 · Пок. 2" – leere Teile weglassen. */
  unterzeile(p: Person): string {
    const gen = this.family.generationen().get(p.id);
    const beruf = p.beruf ? `${berufSymbol(p.beruf)} ${p.beruf}` : '';
    return [beruf, lebensjahre(p), gen ? `Пок. ${gen}` : ''].filter(Boolean).join(' · ');
  }

  // ===== Zoom =====
  zoomen(faktor: number): void {
    this.flaeche().zoomen(faktor);
  }

  allesZeigen(): void {
    this.aktiveGeneration.set(undefined);
    this.flaeche().allesZeigen();
  }

  private karten(selektor: string): Element[] {
    return Array.from((this.flaecheEl().nativeElement as HTMLElement).querySelectorAll(`app-person-card${selektor}`));
  }
}

/**
 * Setzt den Browser-Zoom zurück, falls das iPhone (z.B. beim Antippen eines Eingabefelds) hineingezoomt hat.
 * Trick: kurz maximum-scale=1 setzen und gleich wieder entfernen – das Herauszoomen mit zwei Fingern bleibt erlaubt.
 */
function browserZoomZuruecksetzen(): void {
  if ((window.visualViewport?.scale ?? 1) <= 1.01) return;
  const meta = document.querySelector<HTMLMetaElement>('meta[name=viewport]');
  if (!meta) return;
  const original = meta.content;
  meta.content = `${original}, maximum-scale=1`;
  setTimeout(() => { meta.content = original; }, 300);
}
