import { Component, DestroyRef, computed, effect, inject, output, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { FamilyService } from '../family.service';
import { Router } from '@angular/router';
import { AuthService } from '../../../auth/auth.service';
import { VerknuepfungService } from '../../../anfragen/verknuepfung.service';
import { fehlerText } from '../../../fehler-text';
import { geburtsReihenfolgeFehler, istErlaubteFotoUrl } from '../regeln';
import { BERUF_VORSCHLAEGE, berufSymbol } from '../berufe';
import { Geschlecht, Person, PersonDaten } from '../person.model';
import { Ranke } from '../ranke/ranke';
import { DatumFeld, datumFehlerText } from '../datum-feld/datum-feld';
import { alter, datumText, initialen, istVerstorben, jahreWort, lebensjahre } from '../person-utils';

/**
 * Panel-Modi: Ansicht oder Schnellformular für eine NEUE Person (Kind, Partner, ohne Verwandte).
 * Bearbeitet wird auf der Profilseite (/person/:id).
 */
type Modus = 'ansicht' | 'kind' | 'partner' | 'neu';

/** Sterbedatum darf nicht vor dem Geburtsdatum liegen (Zukunft prüft das Datumsfeld selbst). */
function datumPruefung(group: AbstractControl): ValidationErrors | null {
  const { geburtsdatum, sterbedatum, verstorben } = group.value;
  if (!verstorben || !sterbedatum) return null;
  if (geburtsdatum && sterbedatum < geburtsdatum) return { todVorGeburt: true };
  return null;
}

/** Foto: nur eigener Pfad (/images/…) oder http(s)-Adresse. */
function fotoPruefung(control: AbstractControl): ValidationErrors | null {
  const wert = (control.value ?? '').trim();
  return !wert || istErlaubteFotoUrl(wert) ? null : { fotoUrl: true };
}

/** Name darf nicht nur aus Leerzeichen bestehen. */
const nichtLeer = Validators.pattern(/\S/);

@Component({
  selector: 'app-person-panel',
  imports: [ReactiveFormsModule, Ranke, DatumFeld],
  templateUrl: './person-panel.html',
  styleUrl: './person-panel.css',
  host: { '(document:keydown.escape)': 'geschlossen.emit()' },
})
export class PersonPanel {
  protected readonly family = inject(FamilyService);
  protected readonly auth = inject(AuthService);
  protected readonly verknuepfung = inject(VerknuepfungService);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);

  /** Fehlermeldung zu Beziehungen/Duplikaten (wird über den Buttons angezeigt). */
  readonly beziehungsFehler = signal('');
  /** Verhindert doppeltes Speichern durch Doppelklick. */
  private gesperrt = false;

  readonly geschlossen = output<void>();

  readonly modus = signal<Modus>('ansicht');

  readonly person = computed(() => this.family.finde(this.family.ausgewaehltId() ?? undefined));
  readonly partner = computed(() => {
    const p = this.person();
    return p ? this.family.partnerVon(p) : undefined;
  });
  readonly eltern = computed(() =>
    (this.person()?.elternIds ?? [])
      .map(id => this.family.finde(id))
      .filter((p): p is Person => !!p),
  );
  readonly kinder = computed(() => {
    const p = this.person();
    return p ? this.family.kinderVon(p) : [];
  });

  readonly form = this.fb.nonNullable.group(
    {
      vorname: ['', [Validators.required, nichtLeer, Validators.maxLength(100)]],
      nachname: ['', Validators.maxLength(100)],
      geschlecht: ['maennlich' as Geschlecht, Validators.required],
      geburtsdatum: ['', Validators.required], // Pflichtfeld
      verstorben: [false],
      sterbedatum: [''],
      geburtsort: ['', Validators.maxLength(100)],
      beruf: ['', Validators.maxLength(100)],
      biografie: ['', Validators.maxLength(10000)],
      fotoUrl: ['', [Validators.maxLength(2000), fotoPruefung]],
    },
    { validators: datumPruefung },
  );
  private readonly formWerte = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  /** Was oben im Bild gezeigt wird: in der Ansicht die Person, beim Bearbeiten live das Formular. */
  readonly hero = computed(() => {
    const p = this.person();
    if (this.modus() === 'ansicht' && p) {
      return { foto: p.fotoUrl, initialen: initialen(p), titel: `${p.vorname} ${p.nachname}`,
               jahre: lebensjahre(p), verstorben: istVerstorben(p), geschlecht: p.geschlecht };
    }
    this.formWerte(); // bei jeder Eingabe neu berechnen
    const w = this.form.getRawValue(); // inkl. gesperrter Felder
    const vorschau = { vorname: w.vorname ?? '', nachname: w.nachname ?? '', elternIds: [],
                       id: '', geschlecht: w.geschlecht ?? 'maennlich', verstorben: w.verstorben,
                       geburtsdatum: w.geburtsdatum, sterbedatum: w.verstorben ? w.sterbedatum : '' } as Person;
    return { foto: w.fotoUrl?.trim(), initialen: initialen(vorschau) || '?', titel: this.titel(),
             jahre: lebensjahre(vorschau), verstorben: istVerstorben(vorschau), geschlecht: vorschau.geschlecht };
  });

  readonly titel = computed(() => {
    switch (this.modus()) {
      case 'kind': return `Ребёнок для ${this.person()?.vorname}`;
      case 'partner': return `Супруг(а) для ${this.person()?.vorname}`;
      case 'neu': return 'Новый человек';
      default: return '';
    }
  });

  readonly generation = computed(() => {
    const p = this.person();
    return this.modus() === 'ansicht' && p ? this.family.generationen().get(p.id) : undefined;
  });

  // Hilfsfunktionen fürs Template
  protected readonly datumText = datumText;
  protected readonly datumFehlerText = datumFehlerText;
  protected readonly istVerstorben = istVerstorben;
  protected readonly berufSymbol = berufSymbol;
  protected readonly berufVorschlaege = BERUF_VORSCHLAEGE;
  readonly alter = computed(() => { const p = this.person(); return p ? alter(p) : undefined; });
  readonly alterText = computed(() => { const a = this.alter(); return a === undefined ? '' : `${a} ${jahreWort(a)}`; });

  /** Ist die geöffnete Person der angemeldete Benutzer selbst? */
  readonly istIch = computed(() => !!this.person() && this.verknuepfung.personId() === this.person()!.id);
  /** Offene "Это я"-Anfrage genau für diese Person */
  readonly meineOffeneAnfrage = computed(() => {
    const a = this.verknuepfung.offeneVerknuepfung();
    return a && a.personId === this.person()?.id ? a : undefined;
  });
  /** Darf für diese Person "Это я" wählen */
  readonly darfDasBinIch = computed(() =>
    this.verknuepfung.darfAnfragen() && !!this.person() && !this.verknuepfung.vergeben().has(this.person()!.id));
  readonly anfrageMeldung = signal<{ text: string; fehler?: boolean } | undefined>(undefined);

  /** z.B. "Изменено 24.11.2026, 10:15 · Анна" */
  readonly aenderungsInfo = computed(() => {
    const p = this.person();
    if (!p?.geaendertAm) return '';
    const wann = new Date(p.geaendertAm).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
    return `Изменено ${wann}` + (p.geaendertVon ? ` · ${p.geaendertVon}` : '');
  });

  constructor() {
    // Ungespeicherte Eingaben melden (für Rückfrage beim Wechseln/Schließen)
    effect(() => {
      this.formWerte();
      const formularOffen = this.modus() !== 'ansicht';
      untracked(() => this.family.ungespeichert.set(formularOffen && this.form.dirty));
    });
    inject(DestroyRef).onDestroy(() => this.family.ungespeichert.set(false));

    // Bei jeder neuen Auswahl wieder in die Ansicht wechseln (bzw. Formular für neue Person).
    effect(() => {
      const id = this.family.ausgewaehltId();
      untracked(() => this.starten(id === null ? 'neu' : 'ansicht'));
    });
  }

  starten(modus: Modus): void {
    const p = this.person();
    this.gesperrt = false;
    this.beziehungsFehler.set('');
    this.anfrageMeldung.set(undefined);
    this.form.reset();
    if (modus === 'kind' && p) {
      const vater = p.geschlecht === 'maennlich' ? p : this.partner();
      this.form.patchValue({ nachname: vater?.nachname ?? p.nachname });
    } else if (modus === 'partner' && p) {
      this.form.patchValue({ geschlecht: p.geschlecht === 'maennlich' ? 'weiblich' : 'maennlich' });
    }
    this.modus.set(modus);
  }

  /** Kind um eine Stelle nach links (-1) oder rechts (+1) verschieben und sofort speichern. */
  kindVerschieben(index: number, richtung: -1 | 1): void {
    const p = this.person();
    const ids = this.kinder().map(k => k.id);
    const ziel = index + richtung;
    if (!p || ziel < 0 || ziel >= ids.length) return;
    [ids[index], ids[ziel]] = [ids[ziel], ids[index]];
    this.family.kinderReihenfolgeSetzen(p, ids);
  }

  auswaehlen(person: Person): void {
    this.family.auswaehlen(person.id);
  }

  /** Vollständiges Profil öffnen – optional direkt im Bearbeitungsmodus. */
  profilOeffnen(bearbeiten = false): void {
    const p = this.person();
    if (p) void this.router.navigate(['/person', p.id], { queryParams: bearbeiten ? { bearbeiten: 1 } : {} });
  }

  speichern(): void {
    if (this.gesperrt) return;
    this.beziehungsFehler.set('');
    // Ein ausgeblendetes Sterbedatum (nicht verstorben) darf das Speichern nicht verhindern.
    if (!this.form.controls.verstorben.value) this.form.controls.sterbedatum.setErrors(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const daten = this.formDaten();
    const p = this.person();
    if (!this.beziehungenPruefen(daten, p)) return;

    // Ab hier wird gespeichert: Formular gilt nicht mehr als "ungespeichert"
    this.gesperrt = true;
    this.family.ungespeichert.set(false);

    switch (this.modus()) {
      case 'kind':
        if (p) this.auswaehlen(this.family.kindHinzufuegen(p, daten));
        break;
      case 'partner':
        if (p) this.auswaehlen(this.family.partnerHinzufuegen(p, daten));
        break;
      case 'neu':
        this.auswaehlen(this.family.personHinzufuegen(daten));
        break;
    }
  }

  /**
   * Prüft Duplikate und Geburtsreihenfolge, bevor gespeichert wird.
   * Gibt false zurück, wenn nicht gespeichert werden soll.
   */
  private beziehungenPruefen(daten: PersonDaten, p: Person | undefined): boolean {
    const modus = this.modus();
    const duplikat = this.family.duplikat(daten);
    if (duplikat) {
      this.beziehungsFehler.set(`Такой человек уже есть в дереве: ${duplikat.vorname} ${duplikat.nachname} (${duplikat.geburtsdatum}).`);
      return false;
    }

    const eltern = modus === 'kind' && p ? [p, this.partner()].filter((e): e is Person => !!e) : [];
    const fehler = geburtsReihenfolgeFehler(daten.geburtsdatum, eltern, []);
    if (fehler) {
      this.beziehungsFehler.set(fehler);
      return false;
    }

    // Neue Person mit gleichem Namen (ohne eindeutiges Datum): nachfragen
    {
      const aehnliche = this.family.aehnliche(daten);
      if (aehnliche.length) {
        const liste = aehnliche.map(a => `• ${a.vorname} ${a.nachname}${a.geburtsdatum ? ', ' + a.geburtsdatum : ''}`).join('\n');
        if (!confirm(`В дереве уже есть человек с таким именем:\n${liste}\n\nЭто другой человек? Нажмите «OK», чтобы всё равно добавить.`)) {
          return false;
        }
      }
    }
    return true;
  }

  /** "Это я": Anfrage an den Administrator senden. */
  async dasBinIch(): Promise<void> {
    const p = this.person();
    if (!p || !confirm(`Отправить администратору запрос: «Это я — ${p.vorname} ${p.nachname}»?\n\nПосле подтверждения вы сможете изменять свои данные.`)) return;
    try {
      const a = await this.verknuepfung.dasBinIch(p.id);
      this.anfrageMeldung.set({
        text: a.status === 'bestaetigt' ? 'Готово: это вы.' : 'Запрос отправлен. Администратор скоро его проверит.',
      });
    } catch (e) {
      this.anfrageMeldung.set({ text: fehlerText(e, 'Не получилось'), fehler: true });
    }
  }

  abbrechen(): void {
    this.family.ungespeichert.set(false);
    if (this.modus() === 'neu') this.geschlossen.emit();
    else this.starten('ansicht');
  }

  loeschen(): void {
    const p = this.person();
    if (!p) return;
    const folgen: string[] = [];
    const kinder = this.family.personen().filter(k => k.elternIds.includes(p.id));
    if (kinder.length) folgen.push(`• связь с детьми (${kinder.map(k => k.vorname).join(', ')}) будет удалена`);
    if (this.partner()) folgen.push(`• брак с ${this.partner()!.vorname} будет удалён`);
    const text = `Удалить ${p.vorname} ${p.nachname}?` + (folgen.length ? `\n\n${folgen.join('\n')}` : '')
      + '\n\nОтменить удаление можно только через резервную копию.';
    if (confirm(text)) this.family.loeschen(p.id);
  }

  /** Leere Felder als "nicht gesetzt" (undefined) speichern. */
  private formDaten(): PersonDaten {
    const w = this.form.getRawValue();
    const leer = (s: string | undefined) => s?.trim() || undefined;
    return {
      vorname: w.vorname.trim(),
      nachname: w.nachname.trim(),
      geschlecht: w.geschlecht,
      geburtsdatum: leer(w.geburtsdatum),
      verstorben: w.verstorben || undefined,
      sterbedatum: w.verstorben ? leer(w.sterbedatum) : undefined,
      geburtsort: leer(w.geburtsort),
      beruf: leer(w.beruf),
      biografie: leer(w.biografie),
      fotoUrl: leer(w.fotoUrl),
    };
  }
}
