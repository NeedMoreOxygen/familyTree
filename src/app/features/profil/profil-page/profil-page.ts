import { Component, DestroyRef, DoCheck, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule, NgForm } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { FamilyService } from '../../family-tree/family.service';
import { AuthService } from '../../../auth/auth.service';
import { VerknuepfungService } from '../../../anfragen/verknuepfung.service';
import {
  BildungsArt, BildungsEintrag, Familienstand, Person, PersonDaten, Profil, PROFIL_LISTEN, ProfilListe, Taetigkeit,
} from '../../family-tree/person.model';
import { datumText, initialen, istVerstorben, lebensjahre, alter, jahreWort, kinderSortieren } from '../../family-tree/person-utils';
import { geburtsReihenfolgeFehler } from '../../family-tree/regeln';
import { BERUF_VORSCHLAEGE, berufSymbol } from '../../family-tree/berufe';
import { DatumFeld, datumFehlerText } from '../../family-tree/datum-feld/datum-feld';
import { ChipsEingabe } from '../chips-eingabe/chips-eingabe';
import { ZeitpunktFeld } from '../zeitpunkt-feld/zeitpunkt-feld';
import { MedienArchiv } from '../medien-archiv/medien-archiv';
import { MAX_DATEI_BYTES, MedienService } from '../medien.service';
import { fehlerText } from '../../../fehler-text';

/** Profil mit allen Listen vorhanden (leicht zu bearbeiten) */
type VollProfil = Profil & Record<ProfilListe, string[]> & { bildung: BildungsEintrag[]; taetigkeiten: Taetigkeit[] };

interface Entwurf {
  daten: PersonDaten & { profil: VollProfil };
  /** '' = nicht verknüpft */
  vaterId: string;
  mutterId: string;
  partnerId: string;
}

export const FAMILIENSTAND_TEXT: Record<Familienstand, string> = {
  ledig: 'не женат / не замужем',
  verheiratet: 'женат / замужем',
  geschieden: 'разведён(а)',
  verwitwet: 'вдовец / вдова',
  partnerschaft: 'в гражданском браке',
};

export const BILDUNG_TEXT: Record<BildungsArt, string> = {
  kindergarten: 'Детский сад',
  schule: 'Школа',
  universitaet: 'Университет',
  master: 'Магистратура',
  sprachkurs: 'Языковые курсы',
  onlinekurs: 'Онлайн-курсы',
  zertifikat: 'Сертификаты',
};

export const LISTEN_TEXT: Record<ProfilListe, string> = {
  faehigkeiten: 'Навыки',
  weitereSprachen: 'Другие языки',
  erfolge: 'Профессиональные достижения',
  projekte: 'Реализованные проекты',
  auszeichnungen: 'Награды',
  lieblingsbeschaeftigungen: 'Любимые занятия',
  hobbys: 'Хобби',
  lieblingsfarben: 'Любимые цвета',
  lieblingsgetraenke: 'Любимые напитки',
  lieblingsbuecher: 'Любимые книги',
  lieblingsfilme: 'Любимые фильмы',
  lieblingssportarten: 'Любимые виды спорта',
  lieblingsessen: 'Любимая еда',
  talente: 'Особые таланты',
  traeume: 'Мечты и желания',
  laender: 'Посещённые страны',
  staedte: 'Посещённые города',
};

const ABSCHNITTE = [
  ['grund', 'Основное'], ['herkunft', 'Семья'], ['bildung', 'Образование'],
  ['beruf', 'Карьера'], ['skills', 'Навыки'], ['interessen', 'Интересы'], ['reisen', 'Путешествия'],
  ['biografie', 'Биография'], ['archiv', 'Архив'],
] as const;

const ZEITPUNKT = /^\d{4}(-(0[1-9]|1[0-2]))?$/;
const MONATE_KURZ = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

/**
 * Vollständiges Profil einer Person: ansehen und (mit Berechtigung) bearbeiten.
 * Admin/Redakteur: alles. Verknüpfte Person selbst: alles außer Geschlecht, Geburtsdatum, Tod, Adresse, Verknüpfungen.
 */
@Component({
  selector: 'app-profil-page',
  imports: [FormsModule, RouterLink, DatePipe, DatumFeld, ChipsEingabe, ZeitpunktFeld, MedienArchiv],
  templateUrl: './profil-page.html',
  styleUrl: './profil-page.css',
  host: {
    '(document:keydown.control.s)': 'tastenSpeichern($event)',
    '(document:keydown.meta.s)': 'tastenSpeichern($event)',
  },
})
export class ProfilPage implements DoCheck {
  protected readonly family = inject(FamilyService);
  protected readonly auth = inject(AuthService);
  private readonly verknuepfung = inject(VerknuepfungService);
  private readonly router = inject(Router);
  private readonly medien = inject(MedienService);

  /** aus der URL /person/:id */
  readonly id = input.required<string>();
  /** ?bearbeiten=1 öffnet direkt die Bearbeitung */
  readonly bearbeiten = input<string>();

  protected readonly abschnitte = ABSCHNITTE;
  protected readonly familienstaende = Object.keys(FAMILIENSTAND_TEXT) as Familienstand[];
  protected readonly familienstandText = FAMILIENSTAND_TEXT;
  protected readonly bildungsarten = Object.keys(BILDUNG_TEXT) as BildungsArt[];
  protected readonly bildungText = BILDUNG_TEXT;
  protected readonly listenText = LISTEN_TEXT;
  protected readonly interessenListen: ProfilListe[] = [
    'hobbys', 'lieblingsbeschaeftigungen', 'lieblingsfarben', 'lieblingsgetraenke', 'lieblingsbuecher',
    'lieblingsfilme', 'lieblingssportarten', 'lieblingsessen', 'talente', 'traeume',
  ];
  protected readonly berufsListen: ProfilListe[] = ['erfolge', 'projekte', 'auszeichnungen'];
  protected readonly reiseListen: ProfilListe[] = ['laender', 'staedte'];
  protected readonly datumText = datumText;
  protected readonly datumFehlerText = datumFehlerText;
  protected readonly initialen = initialen;
  protected readonly berufVorschlaege = BERUF_VORSCHLAEGE;
  protected readonly berufSymbol = berufSymbol;

  private readonly formular = viewChild<NgForm>('formular');
  private readonly archiv = viewChild(MedienArchiv);

  readonly person = computed(() => this.family.finde(this.id()));
  readonly istIch = computed(() => this.verknuepfung.personId() === this.id());
  /** Admin/Redakteur dürfen alles */
  readonly darfAlles = computed(() => this.auth.darfBearbeiten());
  /** Die Person selbst darf mit Einschränkungen bearbeiten */
  readonly darfBearbeiten = computed(() => this.darfAlles() || this.istIch());
  readonly selbstModus = computed(() => !this.darfAlles() && this.istIch());
  /** Adresse eintragen: der Admin und die Person selbst */
  readonly darfAdresse = computed(() => this.auth.istAdmin() || this.istIch());
  /** Eintrag, für den gerade ein Zertifikat hochgeladen wird */
  readonly zertifikatLaedt = signal<BildungsEintrag | undefined>(undefined);

  readonly imBearbeiten = signal(false);
  /** Arbeitskopie während der Bearbeitung (wird direkt von den Eingabefeldern verändert) */
  entwurf: Entwurf | undefined;
  private original = '';
  /** Für welche Person der Entwurf gilt */
  private entwurfFuer = '';
  readonly fehler = signal<string[]>([]);
  readonly gespeichertHinweis = signal(false);
  readonly fotoLaeuft = signal(false);

  // ===== Verwandtschaft (immer aus den echten Daten) =====
  readonly vater = computed(() => this.elternteil('maennlich'));
  readonly mutter = computed(() => this.elternteil('weiblich'));
  readonly partner = computed(() => { const p = this.person(); return p ? this.family.partnerVon(p) : undefined; });
  readonly kinder = computed(() => kinderSortieren(this.family.personen().filter(k => k.elternIds.includes(this.id()))));
  readonly geschwister = computed(() => {
    const eltern = this.person()?.elternIds ?? [];
    return this.family.personen().filter(p => p.id !== this.id() && p.elternIds.some(e => eltern.includes(e)));
  });
  /** Nachkommen dürfen nicht Eltern werden (Kreis) */
  private readonly nachkommen = computed(() => {
    const ergebnis = new Set<string>();
    const offen = [this.id()];
    while (offen.length) {
      const id = offen.pop()!;
      for (const k of this.family.personen().filter(p => p.elternIds.includes(id))) {
        if (!ergebnis.has(k.id)) { ergebnis.add(k.id); offen.push(k.id); }
      }
    }
    return ergebnis;
  });
  readonly vaterOptionen = computed(() => this.elternOptionen('maennlich'));
  readonly mutterOptionen = computed(() => this.elternOptionen('weiblich'));
  readonly partnerOptionen = computed(() => {
    const p = this.person();
    return this.sortiert(this.family.personen().filter(x =>
      x.id !== this.id() && (!x.partnerId || x.partnerId === this.id())
      && !p?.elternIds.includes(x.id) && !x.elternIds.includes(this.id())));
  });

  readonly profilAnsicht = computed(() => this.person()?.profil ?? {});
  readonly alterText = computed(() => {
    const p = this.person();
    const a = p ? alter(p) : undefined;
    return a === undefined ? '' : `${a} ${jahreWort(a)}`;
  });
  readonly generation = computed(() => this.family.generationen().get(this.id()));

  constructor() {
    // Beim Verlassen keine "ungespeichert"-Markierung zurücklassen (sonst fragt der Baum beim Schließen nach)
    inject(DestroyRef).onDestroy(() => this.family.ungespeichert.set(false));

    // Direkt aufgerufen (ohne Baumseite)? Dann eigene Verknüpfung ("это я") hier laden.
    if (!this.verknuepfung.geladen()) void this.verknuepfung.laden().catch(() => {});

    // Neue Person (Link zu Verwandten) oder ?bearbeiten=1: Ansicht zurücksetzen bzw. Bearbeitung starten.
    // darfBearbeiten wird mitverfolgt, weil die Verknüpfung evtl. erst nach den Personendaten geladen ist.
    effect(() => {
      const id = this.id();
      const p = this.person();
      const bearbeitenGewuenscht = this.bearbeiten() === '1';
      const darf = this.darfBearbeiten();
      untracked(() => {
        if (!p) return;
        if (this.entwurf && this.imBearbeiten() && this.entwurfFuer === id) return;
        this.imBearbeiten.set(false);
        this.entwurf = undefined;
        if (bearbeitenGewuenscht && darf) this.bearbeitenStarten();
      });
    });
  }

  ngDoCheck(): void {
    const geaendert = this.istGeaendert();
    if (this.family.ungespeichert() !== geaendert) this.family.ungespeichert.set(geaendert);
  }

  // ===== Anzeige-Hilfen =====
  jahre(p: Person): string { return lebensjahre(p); }
  verstorben(p: Person): boolean { return istVerstorben(p); }
  liste(feld: ProfilListe): string[] { return this.profilAnsicht()[feld] ?? []; }
  hatListen(felder: ProfilListe[]): boolean { return felder.some(f => this.liste(f).length); }

  /** Nicht-leere Teile mit Trennzeichen verbinden */
  verbinden(trenner: string, ...teile: (string | undefined)[]): string {
    return teile.filter(t => !!t).join(trenner);
  }

  zeit(z?: string): string {
    if (!z) return '';
    const [j, m] = z.split('-');
    return m ? `${MONATE_KURZ[Number(m) - 1]} ${j}` : j;
  }

  zeitraum(von?: string, bis?: string, aktuell?: boolean): string {
    const ende = aktuell ? 'по настоящее время' : this.zeit(bis);
    if (von && ende) return `${this.zeit(von)} – ${ende}`;
    return von ? `с ${this.zeit(von)}` : ende ? `до ${ende}` : '';
  }

  bildungNach(art: BildungsArt, quelle: BildungsEintrag[] = this.profilAnsicht().bildung ?? []): BildungsEintrag[] {
    return quelle.filter(b => b.art === art);
  }

  taetigkeitenSortiert(): Taetigkeit[] {
    return [...(this.profilAnsicht().taetigkeiten ?? [])]
      .sort((a, b) => Number(!!b.aktuell) - Number(!!a.aktuell) || (b.von ?? '').localeCompare(a.von ?? ''));
  }

  name(p: Person): string {
    const j = lebensjahre(p);
    return `${p.vorname} ${p.nachname}`.trim() + (j ? ` (${j})` : '');
  }

  springen(abschnitt: string): void {
    document.getElementById(`abschnitt-${abschnitt}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ===== Bearbeiten =====
  bearbeitenStarten(): void {
    const p = this.person();
    if (!p || !this.darfBearbeiten()) return;
    const profil = structuredClone(p.profil ?? {}) as VollProfil;
    for (const feld of PROFIL_LISTEN) profil[feld] = profil[feld] ?? [];
    profil.bildung = profil.bildung ?? [];
    profil.taetigkeiten = profil.taetigkeiten ?? [];
    const { id: _id, partnerId: _partner, elternIds: _eltern, geaendertAm: _am, geaendertVon: _von, ...daten } = structuredClone(p);
    this.entwurf = {
      daten: { ...daten, verstorben: istVerstorben(p), profil },
      vaterId: this.vater()?.id ?? '',
      mutterId: this.mutter()?.id ?? '',
      partnerId: p.partnerId ?? '',
    };
    this.entwurfFuer = p.id;
    this.original = JSON.stringify(this.entwurf);
    this.fehler.set([]);
    this.gespeichertHinweis.set(false);
    this.imBearbeiten.set(true);
  }

  istGeaendert(): boolean {
    return !!this.entwurf && this.imBearbeiten() && JSON.stringify(this.entwurf) !== this.original;
  }

  abbrechen(): void {
    if (this.istGeaendert() && !confirm('Отменить все несохранённые изменения?')) return;
    this.beenden();
  }

  /** Für die Routen-Absicherung: Seite mit ungespeicherten Änderungen verlassen? */
  darfVerlassen(): boolean {
    if (!this.istGeaendert()) return true;
    const ok = confirm('Есть несохранённые изменения. Уйти без сохранения?');
    if (ok) this.beenden();
    return ok;
  }

  tastenSpeichern(e: Event): void {
    if (!this.imBearbeiten()) return;
    e.preventDefault();
    this.speichern();
  }

  bildungHinzufuegen(art: BildungsArt): void {
    this.entwurf?.daten.profil.bildung.push({ art, einrichtung: '' });
  }

  bildungEntfernen(eintrag: BildungsEintrag): void {
    const p = this.entwurf!.daten.profil;
    p.bildung = p.bildung.filter(b => b !== eintrag);
  }

  /** Foto/Scan eines Zertifikats hochladen (landet auch im Archiv unter "Сертификаты"). */
  async zertifikatHochladen(eintrag: BildungsEintrag, ereignis: Event): Promise<void> {
    const feld = ereignis.target as HTMLInputElement;
    const datei = feld.files?.[0];
    feld.value = '';
    if (!datei) return;
    if (datei.size > MAX_DATEI_BYTES) {
      this.fehler.set(['Файл сертификата больше 50 МБ']);
      return;
    }
    this.zertifikatLaedt.set(eintrag);
    try {
      const titel = eintrag.einrichtung?.trim() || BILDUNG_TEXT[eintrag.art];
      const m = await this.medien.hochladen(this.id(), datei, 'zertifikate', titel);
      eintrag.bildId = m.id;
      void this.archiv()?.laden(); // erscheint auch im Archiv
    } catch (err) {
      this.fehler.set([fehlerText(err, 'Не удалось загрузить сертификат')]);
    } finally {
      this.zertifikatLaedt.set(undefined);
    }
  }

  taetigkeitHinzufuegen(): void {
    this.entwurf?.daten.profil.taetigkeiten.unshift({ arbeitgeber: '' });
  }

  taetigkeitEntfernen(eintrag: Taetigkeit): void {
    const p = this.entwurf!.daten.profil;
    p.taetigkeiten = p.taetigkeiten.filter(t => t !== eintrag);
  }

  speichern(): void {
    const e = this.entwurf;
    const p = this.person();
    if (!e || !p) return;
    this.formular()?.form.markAllAsTouched();
    const fehler = this.pruefen(e, p);
    this.fehler.set(fehler);
    if (fehler.length) return;

    // Verknüpfter Elternteil ersetzt den frei eingetragenen Namen
    if (e.vaterId) e.daten.profil.vaterName = undefined;
    if (e.mutterId) e.daten.profil.mutterName = undefined;
    const daten = bereinigen(e.daten);
    if (this.selbstModus()) {
      this.family.eigeneDatenAktualisieren(p.id, daten);
    } else {
      this.family.aktualisieren(p.id, daten);
      const vorher = JSON.parse(this.original) as Entwurf;
      if (e.vaterId !== vorher.vaterId || e.mutterId !== vorher.mutterId) {
        this.family.elternSetzen(p.id, e.vaterId || null, e.mutterId || null);
      }
      if (e.partnerId !== vorher.partnerId) this.family.eheSetzen(p.id, e.partnerId || null);
    }
    this.beenden();
    this.gespeichertHinweis.set(true);
    setTimeout(() => this.gespeichertHinweis.set(false), 4000);
  }

  async fotoGewaehlt(ereignis: Event): Promise<void> {
    const feld = ereignis.target as HTMLInputElement;
    const datei = feld.files?.[0];
    feld.value = '';
    if (!datei) return;
    this.fotoLaeuft.set(true);
    try {
      const url = await this.family.profilbildHochladen(this.id(), datei);
      // Läuft gerade die Bearbeitung, enthält der Entwurf noch die alte Foto-Adresse.
      // Ohne Anpassung würde "Сохранить" das neue Foto wieder überschreiben.
      if (this.entwurf && this.entwurfFuer === this.id()) {
        this.entwurf.daten.fotoUrl = url;
        const original = JSON.parse(this.original) as Entwurf;
        original.daten.fotoUrl = url;
        this.original = JSON.stringify(original);
      }
    } catch (err) {
      alert(fehlerText(err, 'Не удалось загрузить фото'));
    } finally {
      this.fotoLaeuft.set(false);
    }
  }

  /**
   * Zurück zum Baum: die Person wird im Baum herangezoomt und hervorgehoben.
   * Auf dem Handy bleibt das Panel zu (es würde den ganzen Bildschirm verdecken),
   * am PC öffnet sich das Panel daneben.
   *
   * imBaumZeigen wird schon VOR der Navigation gesetzt: so passt die neue Baumseite
   * nicht erst den ganzen Baum ein, sondern zentriert direkt auf die Person – erst
   * nachdem das Panel geöffnet und der Baumbereich schmaler geworden ist.
   */
  zumBaum(): void {
    const id = this.id();
    const handy = window.matchMedia('(max-width: 800px)').matches;
    // Ohne Nachfrage: ungespeicherte Änderungen prüft bereits darfVerlassen() (canDeactivate)
    this.family.ausgewaehltId.set(handy ? undefined : id);
    this.family.imBaumZeigen.set({ id });
    void this.router.navigateByUrl('/').then(ok => {
      if (!ok) this.family.imBaumZeigen.set(undefined);
    });
  }

  // ===== intern =====
  private beenden(): void {
    this.imBearbeiten.set(false);
    this.entwurf = undefined;
    this.fehler.set([]);
    this.family.ungespeichert.set(false);
    if (this.bearbeiten()) void this.router.navigate([], { queryParams: {}, replaceUrl: true });
  }

  private pruefen(e: Entwurf, p: Person): string[] {
    const fehler: string[] = [];
    const d = e.daten;
    if (!d.vorname?.trim()) fehler.push('Укажите имя');
    if (!this.selbstModus() && !d.geburtsdatum) fehler.push('Укажите дату рождения');
    if (this.formular()?.invalid) fehler.push('Проверьте поля, отмеченные красным');
    d.profil.bildung.forEach((b, i) => {
      if (!b.einrichtung?.trim()) fehler.push(`${BILDUNG_TEXT[b.art]} №${i + 1}: укажите название (или удалите запись)`);
      fehler.push(...this.zeitFehler(b.von, b.bis, b.einrichtung || BILDUNG_TEXT[b.art]));
    });
    d.profil.taetigkeiten.forEach((t, i) => {
      if (!t.arbeitgeber?.trim()) fehler.push(`Место работы №${i + 1}: укажите работодателя (или удалите запись)`);
      fehler.push(...this.zeitFehler(t.von, t.aktuell ? undefined : t.bis, t.arbeitgeber || 'Место работы'));
    });
    const duplikat = this.family.duplikat(d, p.id);
    if (duplikat) fehler.push(`Такой человек уже есть в дереве: ${duplikat.vorname} ${duplikat.nachname} (${duplikat.geburtsdatum})`);
    const eltern = [e.vaterId, e.mutterId].map(id => this.family.finde(id)).filter((x): x is Person => !!x);
    const reihenfolge = geburtsReihenfolgeFehler(d.geburtsdatum, eltern, this.kinder());
    if (reihenfolge) fehler.push(reihenfolge);
    return fehler;
  }

  private zeitFehler(von: string | undefined, bis: string | undefined, was: string): string[] {
    const f: string[] = [];
    if (von && !ZEITPUNKT.test(von)) f.push(`${was}: «с» – укажите год из 4 цифр`);
    if (bis && !ZEITPUNKT.test(bis)) f.push(`${was}: «по» – укажите год из 4 цифр`);
    if (von && bis && ZEITPUNKT.test(von) && ZEITPUNKT.test(bis) && bis < von) f.push(`${was}: «по» раньше, чем «с»`);
    return f;
  }

  private elternteil(geschlecht: Person['geschlecht']): Person | undefined {
    return (this.person()?.elternIds ?? []).map(id => this.family.finde(id)).find(e => e?.geschlecht === geschlecht);
  }

  private elternOptionen(geschlecht: Person['geschlecht']): Person[] {
    return this.sortiert(this.family.personen().filter(x =>
      x.geschlecht === geschlecht && x.id !== this.id() && !this.nachkommen().has(x.id) && x.id !== this.person()?.partnerId));
  }

  private sortiert(liste: Person[]): Person[] {
    return [...liste].sort((a, b) => `${a.vorname} ${a.nachname}`.localeCompare(`${b.vorname} ${b.nachname}`));
  }
}

/** Leere Texte, Listen und Einträge entfernen; Texte kürzen. */
function bereinigen(daten: Entwurf['daten']): PersonDaten {
  const sauber = (wert: unknown): unknown => {
    if (typeof wert === 'string') return wert.trim() || undefined;
    if (Array.isArray(wert)) {
      const l = wert.map(sauber).filter(w => w !== undefined);
      return l.length ? l : undefined;
    }
    if (wert && typeof wert === 'object') {
      const o = Object.fromEntries(Object.entries(wert).map(([k, v]) => [k, sauber(v)]).filter(([, v]) => v !== undefined && v !== false));
      return Object.keys(o).length ? o : undefined;
    }
    return wert;
  };
  const d = { ...daten };
  if (!d.verstorben) { d.sterbedatum = undefined; if (d.profil) d.profil = { ...d.profil, sterbeort: undefined }; }
  const ergebnis = sauber(d) as PersonDaten;
  ergebnis.nachname = ergebnis.nachname ?? '';
  return ergebnis;
}
