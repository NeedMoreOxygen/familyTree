/**
 * Maße der Personenkarte (in px). Müssen zu person-card.css passen –
 * die Verbindungslinien docken an diesen Punkten an.
 */
export const KARTE = {
  breite: 150,
  /** Mitte des runden Porträts, gemessen vom oberen Kartenrand */
  portraitMitteY: 56,
  /** Höhe, auf der die Ehe-Linie zwischen zwei Partnern verläuft */
  eheLinieY: 66,
  /** Bis hierhin (vom oberen Rand) läuft die Linie zum Kind – verschwindet hinter dem Kranz */
  andockY: 14,
} as const;
