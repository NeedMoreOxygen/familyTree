import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';

const MIN_SKALA = 0.2;
const MAX_SKALA = 2.5;
/** Ab so vielen Pixeln Bewegung gilt ein Klick als "Ziehen". */
const ZIEH_SCHWELLE = 5;

interface Punkt { x: number; y: number; }
interface Bereich { x: number; y: number; w: number; h: number; }

/**
 * Fläche, deren Inhalt man verschieben (Ziehen mit Maus/Finger) und
 * zoomen (Mausrad, zwei Finger, Methoden) kann.
 */
@Component({
  selector: 'app-zoom-flaeche',
  template: `
    <div #inhalt class="inhalt" [class.animiert]="animiert()" [style.transform]="transform()">
      <ng-content />
    </div>
  `,
  styles: `
    :host {
      display: block; position: relative; overflow: hidden;
      cursor: grab; touch-action: none; user-select: none;
    }
    :host(.zieht) { cursor: grabbing; }
    .inhalt { position: absolute; left: 0; top: 0; transform-origin: 0 0; width: max-content; }
    .inhalt.animiert { transition: transform 0.4s ease; }
  `,
  host: {
    '[class.zieht]': 'zieht()',
    '(pointerdown)': 'zeigerRunter($event)',
    '(pointermove)': 'zeigerBewegt($event)',
    '(pointerup)': 'zeigerHoch($event)',
    '(pointercancel)': 'zeigerHoch($event)',
    '(wheel)': 'mausrad($event)',
  },
})
export class ZoomFlaeche {
  private readonly inhalt = viewChild.required<ElementRef<HTMLElement>>('inhalt');

  readonly x = signal(0);
  readonly y = signal(0);
  readonly skala = signal(1);
  readonly zieht = signal(false);
  readonly animiert = signal(false);

  readonly transform = computed(() => `translate(${this.x()}px, ${this.y()}px) scale(${this.skala()})`);

  /** true, solange die Ansicht automatisch eingepasst ist (Benutzer hat nicht selbst gezoomt/verschoben). */
  private automatisch = true;
  private letzteGroesse = { w: 0, h: 0 };

  private readonly zeiger = new Map<number, Punkt>();
  private startPunkt?: Punkt;
  private wurdeGezogen = false;
  private letzterAbstand?: number;
  private letzteMitte?: Punkt;

  constructor(private readonly host: ElementRef<HTMLElement>) {
    afterNextRender(() => {
      // Nach dem Ziehen darf kein Klick auf eine Karte ausgelöst werden.
      host.nativeElement.addEventListener('click', e => {
        if (this.wurdeGezogen) {
          e.stopPropagation();
          e.preventDefault();
          this.wurdeGezogen = false;
        }
      }, true);
      this.allesZeigen(false);
      this.letzteGroesse = { w: this.breite(), h: this.hoehe() };
      // Fenstergröße ändert sich (Drehen, Panel öffnen …): neu einpassen bzw. Mitte halten
      const beobachter = new ResizeObserver(() => this.groesseGeaendert());
      beobachter.observe(host.nativeElement);
      this.destroyRef.onDestroy(() => beobachter.disconnect());
    });
  }

  private readonly destroyRef = inject(DestroyRef);

  private groesseGeaendert(): void {
    const w = this.breite(), h = this.hoehe();
    if (!w || !h || (w === this.letzteGroesse.w && h === this.letzteGroesse.h)) return;
    if (this.automatisch) {
      this.allesZeigen(false);
    } else {
      this.animiert.set(false);
      this.x.update(v => v + (w - this.letzteGroesse.w) / 2);
      this.y.update(v => v + (h - this.letzteGroesse.h) / 2);
    }
    this.letzteGroesse = { w, h };
  }

  // ===================== Öffentliche Steuerung =====================

  /** Zoomen um einen Faktor, standardmäßig um die Mitte der Fläche. */
  zoomen(faktor: number, um?: Punkt, animiert = true): void {
    this.automatisch = false;
    const punkt = um ?? { x: this.breite() / 2, y: this.hoehe() / 2 };
    const alt = this.skala();
    const neu = begrenzen(alt * faktor, MIN_SKALA, MAX_SKALA);
    this.animiert.set(animiert);
    // Der Punkt unter dem Zeiger bleibt an derselben Stelle.
    this.x.set(punkt.x - ((punkt.x - this.x()) * neu) / alt);
    this.y.set(punkt.y - ((punkt.y - this.y()) * neu) / alt);
    this.skala.set(neu);
  }

  /** Ganzen Inhalt einpassen. */
  allesZeigen(animiert = true): void {
    this.automatisch = true;
    const el = this.inhalt().nativeElement;
    this.bereichEinpassen({ x: 0, y: 0, w: el.offsetWidth, h: el.offsetHeight }, 1, animiert);
  }

  /** Mehrere Elemente (z.B. alle Karten einer Generation) einpassen. */
  elementeZeigen(elemente: Element[], maxSkala = 1): void {
    this.automatisch = false;
    const bereich = this.bereichVon(elemente);
    if (bereich) this.bereichEinpassen(bereich, maxSkala, true);
  }

  /** Verschiebt nur, wenn das Element (teilweise) außerhalb des sichtbaren Bereichs liegt. */
  sichtbarMachen(element: Element): void {
    const r = element.getBoundingClientRect();
    const h = this.host.nativeElement.getBoundingClientRect();
    const rand = 30;
    let dx = 0, dy = 0;
    if (r.left < h.left + rand) dx = h.left + rand - r.left;
    else if (r.right > h.right - rand) dx = h.right - rand - r.right;
    if (r.top < h.top + rand) dy = h.top + rand - r.top;
    else if (r.bottom > h.bottom - rand) dy = h.bottom - rand - r.bottom;
    // Ist das Element größer als die Fläche, lieber zentrieren
    if (r.width > h.width - 2 * rand) dx = h.left + h.width / 2 - (r.left + r.width / 2);
    if (dx || dy) {
      this.automatisch = false;
      this.animiert.set(true);
      this.x.update(v => v + dx);
      this.y.update(v => v + dy);
    }
  }

  /**
   * Ganzen Inhalt für den Druck in breite x hoehe (Pixel) einpassen.
   * Gibt eine Funktion zurück, die die vorherige Ansicht wiederherstellt.
   */
  fuerDruckEinpassen(breite: number, hoehe: number): () => void {
    const vorher = { x: this.x(), y: this.y(), s: this.skala() };
    const el = this.inhalt().nativeElement;
    const w = el.offsetWidth, h = el.offsetHeight;
    const s = Math.min(breite / w, hoehe / h, 1);
    this.animiert.set(false);
    this.skala.set(s);
    this.x.set((breite - s * w) / 2);
    this.y.set(0);
    return () => {
      this.x.set(vorher.x);
      this.y.set(vorher.y);
      this.skala.set(vorher.s);
    };
  }

  // ===================== Maus / Touch =====================

  zeigerRunter(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.animiert.set(false);
    this.zeiger.set(e.pointerId, this.lokal(e));
    if (this.zeiger.size === 1) {
      this.startPunkt = this.lokal(e);
      this.wurdeGezogen = false;
    } else {
      this.pinchZuruecksetzen();
    }
  }

  zeigerBewegt(e: PointerEvent): void {
    const alt = this.zeiger.get(e.pointerId);
    if (!alt) return;
    const neu = this.lokal(e);
    this.zeiger.set(e.pointerId, neu);

    if (this.zeiger.size === 1) {
      if (!this.zieht() && this.startPunkt && abstand(this.startPunkt, neu) > ZIEH_SCHWELLE) {
        this.zieht.set(true);
        this.automatisch = false;
        this.wurdeGezogen = true;
        this.host.nativeElement.setPointerCapture(e.pointerId);
      }
      if (this.zieht()) {
        this.x.update(v => v + neu.x - alt.x);
        this.y.update(v => v + neu.y - alt.y);
      }
    } else if (this.zeiger.size === 2) {
      // Zwei Finger: zoomen + verschieben
      const [a, b] = [...this.zeiger.values()];
      const mitte = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const d = abstand(a, b);
      if (this.letzterAbstand && this.letzteMitte) {
        this.x.update(v => v + mitte.x - this.letzteMitte!.x);
        this.y.update(v => v + mitte.y - this.letzteMitte!.y);
        this.zoomen(d / this.letzterAbstand, mitte, false);
      }
      this.letzterAbstand = d;
      this.letzteMitte = mitte;
      this.wurdeGezogen = true;
    }
  }

  zeigerHoch(e: PointerEvent): void {
    this.zeiger.delete(e.pointerId);
    this.pinchZuruecksetzen();
    if (this.zeiger.size === 0) this.zieht.set(false);
  }

  mausrad(e: WheelEvent): void {
    e.preventDefault();
    // deltaMode 1 = Zeilen (Firefox), sonst Pixel
    const delta = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    this.zoomen(Math.exp(-delta * 0.0015), this.lokal(e), false);
  }

  // ===================== Hilfsfunktionen =====================

  private bereichEinpassen(b: Bereich, maxSkala: number, animiert: boolean): void {
    if (!b.w || !b.h) return;
    const rand = 40;
    const s = begrenzen(
      Math.min((this.breite() - 2 * rand) / b.w, (this.hoehe() - 2 * rand) / b.h, maxSkala),
      MIN_SKALA, MAX_SKALA,
    );
    this.animiert.set(animiert);
    this.skala.set(s);
    this.x.set(this.breite() / 2 - s * (b.x + b.w / 2));
    this.y.set(this.hoehe() / 2 - s * (b.y + b.h / 2));
    this.letzteGroesse = { w: this.breite(), h: this.hoehe() };
  }

  /** Umrandung mehrerer Elemente in Inhalts-Koordinaten (ohne Zoom). */
  private bereichVon(elemente: Element[]): Bereich | undefined {
    if (!elemente.length) return undefined;
    const inhalt = this.inhalt().nativeElement;
    const basis = inhalt.getBoundingClientRect();
    // Tatsächlich angezeigter Zoom (läuft gerade eine Animation, weicht er von skala() ab)
    const s = inhalt.offsetWidth ? basis.width / inhalt.offsetWidth : this.skala();
    let links = Infinity, oben = Infinity, rechts = -Infinity, unten = -Infinity;
    for (const el of elemente) {
      const r = el.getBoundingClientRect();
      links = Math.min(links, r.left); oben = Math.min(oben, r.top);
      rechts = Math.max(rechts, r.right); unten = Math.max(unten, r.bottom);
    }
    return {
      x: (links - basis.left) / s, y: (oben - basis.top) / s,
      w: (rechts - links) / s, h: (unten - oben) / s,
    };
  }

  private lokal(e: MouseEvent): Punkt {
    const r = this.host.nativeElement.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private pinchZuruecksetzen(): void {
    this.letzterAbstand = undefined;
    this.letzteMitte = undefined;
    // Wenn ein Finger bleibt, von dessen Position aus weiterziehen
    const rest = [...this.zeiger.values()][0];
    if (rest) this.startPunkt = rest;
  }

  private breite(): number { return this.host.nativeElement.clientWidth; }
  private hoehe(): number { return this.host.nativeElement.clientHeight; }
}

function begrenzen(wert: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, wert));
}

function abstand(a: Punkt, b: Punkt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
