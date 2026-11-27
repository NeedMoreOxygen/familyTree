import { Component, DestroyRef, ElementRef, Injector, afterNextRender, effect, inject, signal } from '@angular/core';
import { FamilyService } from '../family.service';
import { KARTE } from '../karten-masse';

interface Kasten { x: number; y: number; w: number; h: number; }
interface Blatt { x: number; y: number; winkel: number; }

/**
 * Zeichnet die Verbindungen des Stammbaums als "Holzzweige" mit Blättern:
 *  - Ehe:    waagerechte Linie zwischen den Partnern
 *  - Kinder: von der Mitte der Ehe-Linie (bzw. unter dem Elternteil) senkrecht nach unten
 *            zu einem Querbalken und von dort zu jedem leiblichen Kind.
 * Liegt hinter den Karten im selben (zoombaren) Inhalt; Positionen werden aus dem DOM gemessen.
 */
@Component({
  selector: 'app-linien',
  template: `
    <svg [attr.width]="groesse().w" [attr.height]="groesse().h" aria-hidden="true">
      <defs>
        <linearGradient id="blatt-gruen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#b8d47a" />
          <stop offset="1" stop-color="#5e8a32" />
        </linearGradient>
      </defs>
      <!-- Zweig: dunkler Rand, helles Holz, feiner Glanz -->
      <path class="rand" [attr.d]="pfad()" />
      <path class="holz" [attr.d]="pfad()" />
      <path class="glanz" [attr.d]="pfad()" />
      @for (b of blaetter(); track $index) {
        <g [attr.transform]="'translate(' + b.x + ' ' + b.y + ') rotate(' + b.winkel + ')'">
          <path class="blatt" d="M0 0 Q6 -7 14 -3 Q7 1 0 0 Z" />
          <path class="blatt" d="M0 0 Q6 7 14 3 Q7 -1 0 0 Z" transform="rotate(-70)" />
        </g>
      }
    </svg>
  `,
  styles: `
    :host { position: absolute; left: 0; top: 0; z-index: 0; pointer-events: none; }
    svg { display: block; overflow: visible; }
    path { fill: none; stroke-linecap: round; stroke-linejoin: round; }
    .rand { stroke: #6e4520; stroke-width: 7; }
    .holz { stroke: #d6a165; stroke-width: 4.2; }
    .glanz { stroke: #efc68f; stroke-width: 1.2; transform: translate(-0.8px, -0.8px); }
    .blatt { fill: url(#blatt-gruen); stroke: #3f5f22; stroke-width: 0.8; }
  `,
})
export class Linien {
  private readonly family = inject(FamilyService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  readonly pfad = signal('');
  readonly blaetter = signal<Blatt[]>([]);
  readonly groesse = signal({ w: 0, h: 0 });

  constructor() {
    // Neu zeichnen, wenn sich die Daten ändern …
    effect(() => {
      this.family.personen();
      afterNextRender(() => this.zeichnen(), { injector: this.injector });
    });
    // … und wenn sich die Größe des Baums ändert (z.B. Schrift geladen).
    afterNextRender(() => {
      const beobachter = new ResizeObserver(() => this.zeichnen());
      beobachter.observe(this.baum());
      this.destroyRef.onDestroy(() => beobachter.disconnect());
    });
  }

  /** Der Baum-Container, in dem Linien und Karten liegen. */
  private baum(): HTMLElement {
    return this.host.nativeElement.parentElement!;
  }

  private zeichnen(): void {
    const baum = this.baum();
    const kaesten = new Map<string, Kasten>();
    baum.querySelectorAll<HTMLElement>('app-person-card[data-person-id]').forEach(el => {
      kaesten.set(el.dataset['personId']!, relativePosition(el, baum));
    });

    const teile: string[] = [];
    const blaetter: Blatt[] = [];
    let n = 0; // für abwechselnde Blattrichtung
    const blatt = (x: number, y: number, grund: number) =>
      blaetter.push({ x, y, winkel: grund + (n++ % 2 ? 25 : -25) });

    const mitteX = (k: Kasten) => k.x + k.w / 2;
    const personen = this.family.personen();

    // 1) Ehe-Linien
    const eheMitte = new Map<string, { x: number; y: number }>();
    for (const p of personen) {
      const partnerId = p.partnerId;
      if (!partnerId || p.id > partnerId) continue; // jedes Paar nur einmal
      const a = kaesten.get(p.id), b = kaesten.get(partnerId);
      if (!a || !b) continue;
      const [links, rechts] = mitteX(a) < mitteX(b) ? [a, b] : [b, a];
      const y = Math.max(a.y, b.y) + KARTE.eheLinieY;
      teile.push(`M${mitteX(links)} ${y} H${mitteX(rechts)}`);
      const mitte = { x: (mitteX(links) + mitteX(rechts)) / 2, y };
      eheMitte.set(paarSchluessel(p.id, partnerId), mitte);
    }

    // 2) Kinder nach Elternpaar gruppieren
    const familien = new Map<string, { eltern: string[]; kinder: string[] }>();
    for (const kind of personen) {
      const eltern = kind.elternIds.filter(id => kaesten.has(id)).sort();
      if (!eltern.length || !kaesten.has(kind.id)) continue;
      const schluessel = eltern.join('+');
      if (!familien.has(schluessel)) familien.set(schluessel, { eltern, kinder: [] });
      familien.get(schluessel)!.kinder.push(kind.id);
    }

    // 3) Von den Eltern zum Querbalken und zu jedem Kind
    for (const { eltern, kinder } of familien.values()) {
      const elternKaesten = eltern.map(id => kaesten.get(id)!);
      const kinderKaesten = kinder.map(id => kaesten.get(id)!);

      // Startpunkt: Mitte der Ehe-Linie, sonst unter dem Elternteil
      let start = eltern.length === 2 ? eheMitte.get(paarSchluessel(eltern[0], eltern[1])) : undefined;
      if (!start) {
        const e = elternKaesten[0];
        start = eltern.length === 2
          ? { x: (mitteX(elternKaesten[0]) + mitteX(elternKaesten[1])) / 2, y: e.y + KARTE.eheLinieY }
          : { x: mitteX(e), y: e.y + e.h };
      }

      const elternUnten = Math.max(...elternKaesten.map(k => k.y + k.h));
      const kinderOben = Math.min(...kinderKaesten.map(k => k.y));
      const balkenY = Math.round((elternUnten + kinderOben) / 2);

      teile.push(`M${start.x} ${start.y} V${balkenY}`);
      const xs = [start.x, ...kinderKaesten.map(mitteX)];
      const links = Math.min(...xs), rechts = Math.max(...xs);
      if (rechts - links > 1) teile.push(`M${links} ${balkenY} H${rechts}`);
      for (const k of kinderKaesten) teile.push(`M${mitteX(k)} ${balkenY} V${k.y + KARTE.andockY}`);

      // Blätter: am Abzweig unter den Eltern, an den Balkenenden und an jedem Kind-Abzweig
      if (eltern.length === 2) blatt(start.x, start.y, -90);
      blatt(start.x, balkenY, 90);
      if (rechts - links > 1) {
        blatt(links, balkenY, 180);
        blatt(rechts, balkenY, 0);
      }
      for (const k of kinderKaesten) {
        const x = mitteX(k);
        if (x !== links && x !== rechts) blatt(x, balkenY, -90);
      }
    }

    this.pfad.set(teile.join(' '));
    this.blaetter.set(blaetter);
    this.groesse.set({ w: baum.scrollWidth, h: baum.scrollHeight });
  }
}

function paarSchluessel(a: string, b: string): string {
  return [a, b].sort().join('+');
}

/** Position relativ zum Baum über offsetLeft/Top – unabhängig vom aktuellen Zoom. */
function relativePosition(el: HTMLElement, bezug: HTMLElement): Kasten {
  let x = 0, y = 0;
  let aktuell: HTMLElement | null = el;
  while (aktuell && aktuell !== bezug) {
    x += aktuell.offsetLeft;
    y += aktuell.offsetTop;
    aktuell = aktuell.offsetParent as HTMLElement | null;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}
