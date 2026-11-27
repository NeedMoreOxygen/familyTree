import { Component } from '@angular/core';

interface Blatt { x: number; y: number; winkel: number; groesse: number; }

/**
 * Grüne Eck-Ranke (SVG) als Schmuck um Fotos lebender Personen.
 * Zeichnet einen Viertelkreis-Zweig für die obere linke Ecke;
 * andere Ecken entstehen per CSS-Drehung.
 */
@Component({
  selector: 'app-ranke',
  template: `
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <defs>
        <linearGradient id="ranke-gruen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#9fbd62" />
          <stop offset="1" stop-color="#5f7f35" />
        </linearGradient>
      </defs>
      <!-- Zweig: Viertelkreis von links unten nach rechts oben -->
      <path d="M8 116 A104 104 0 0 1 112 12" fill="none" stroke="#7a6a3a" stroke-width="1.6" stroke-linecap="round" />
      <!-- kleine Ranken-Kringel an den Enden -->
      <path d="M8 116 q-4 -6 2 -9 q5 -2 4 4" fill="none" stroke="#7a6a3a" stroke-width="1.2" />
      <path d="M112 12 q6 -4 9 2 q2 5 -4 4" fill="none" stroke="#7a6a3a" stroke-width="1.2" />
      @for (b of blaetter; track $index) {
        <path [attr.d]="blattPfad(b)" fill="url(#ranke-gruen)"
              [attr.transform]="'translate(' + b.x + ' ' + b.y + ') rotate(' + b.winkel + ')'" />
      }
      <!-- goldene Knospen -->
      <circle cx="38" cy="40" r="2.6" fill="#e3b955" />
      <circle cx="24" cy="66" r="2" fill="#e3b955" />
      <circle cx="64" cy="22" r="2" fill="#e3b955" />
    </svg>
  `,
  styles: `
    :host { display: block; width: 130px; height: 130px; pointer-events: none; }
    svg { width: 100%; height: 100%; overflow: visible; filter: drop-shadow(0 1px 1px rgba(60, 40, 10, .3)); }
  `,
})
export class Ranke {
  readonly blaetter: Blatt[] = berechneBlaetter();

  /** Blattform: spitzes Oval, an der Basis (0,0) beginnend, entlang der x-Achse. */
  blattPfad(b: Blatt): string {
    const l = b.groesse, w = l * 0.38;
    return `M0 0 Q${l * 0.5} ${-w} ${l} 0 Q${l * 0.5} ${w} 0 0 Z`;
  }
}

function berechneBlaetter(): Blatt[] {
  const mx = 112, my = 116, r = 104; // Kreismittelpunkt (unten rechts) und Radius
  const liste: Blatt[] = [];
  let seite = 1;
  for (let grad = 186; grad <= 264; grad += 9) {
    const rad = (grad * Math.PI) / 180;
    // Blätter werden zur Mitte des Bogens größer
    const mitte = 1 - Math.abs(grad - 225) / 45;
    liste.push({
      x: mx + r * Math.cos(rad),
      y: my + r * Math.sin(rad),
      winkel: grad + 90 + seite * 55,
      groesse: 9 + mitte * 7,
    });
    seite *= -1;
  }
  return liste;
}
