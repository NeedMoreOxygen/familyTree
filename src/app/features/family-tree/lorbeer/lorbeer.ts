import { Component, input } from '@angular/core';

interface Blatt { x: number; y: number; winkel: number; }

const MITTE = 50;
const RADIUS = 40;

/**
 * Lorbeerkranz (SVG) um das Porträt: golden für Verstorbene, grün für Lebende.
 * Wird zentriert über ein rundes Foto gelegt; das Foto sollte ca. 72 % der Kranzgröße haben.
 */
@Component({
  selector: 'app-lorbeer',
  template: `
    <svg [attr.width]="groesse()" [attr.height]="groesse()" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <linearGradient id="lorbeer-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#f7e7b0" />
          <stop offset=".5" stop-color="#d4a548" />
          <stop offset="1" stop-color="#9a7128" />
        </linearGradient>
        <linearGradient id="lorbeer-gruen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#c3d98a" />
          <stop offset=".5" stop-color="#7f9f45" />
          <stop offset="1" stop-color="#4f6d2a" />
        </linearGradient>
      </defs>
      <g [attr.fill]="'url(#lorbeer-' + farbe() + ')'" [attr.stroke]="'url(#lorbeer-' + farbe() + ')'">
        <path d="M50 90 A40 40 0 0 1 23.2 20.3" fill="none" stroke-width="1.3" />
        <path d="M50 90 A40 40 0 0 0 76.8 20.3" fill="none" stroke-width="1.3" />
        @for (b of blaetter; track $index) {
          <ellipse [attr.cx]="b.x" [attr.cy]="b.y" rx="5.5" ry="2.2" stroke="none"
                   [attr.transform]="'rotate(' + b.winkel + ' ' + b.x + ' ' + b.y + ')'" />
        }
        <!-- Schleife unten -->
        <path d="M43 93 Q50 86 57 93 L59 99 L50 94.5 L41 99 Z" stroke="none" />
      </g>
    </svg>
  `,
  styles: `
    :host { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); pointer-events: none; }
    svg { display: block; filter: drop-shadow(0 1px 1px rgba(90, 60, 10, .35)); }
  `,
})
export class Lorbeer {
  readonly groesse = input(100);
  /** gold = Verstorbene, gruen = Lebende */
  readonly farbe = input<'gold' | 'gruen'>('gold');

  readonly blaetter: Blatt[] = berechneBlaetter();
}

/** Blätter entlang des linken Bogens berechnen und für rechts spiegeln. */
function berechneBlaetter(): Blatt[] {
  const links: Blatt[] = [];
  for (let grad = 105; grad <= 225; grad += 20) {
    const rad = (grad * Math.PI) / 180;
    for (const [versatz, kippung] of [[4, -32], [-4, 32]]) {
      links.push({
        x: MITTE + (RADIUS + versatz) * Math.cos(rad),
        y: MITTE + (RADIUS + versatz) * Math.sin(rad),
        winkel: grad + 90 + kippung,
      });
    }
  }
  const rechts = links.map(b => ({ x: 100 - b.x, y: b.y, winkel: 180 - b.winkel }));
  return [...links, ...rechts];
}
