/** Ungültige Eingabe -> HTTP 400 */
export class UngueltigeDaten extends Error {}
/** Widerspricht dem aktuellen Datenstand (Duplikat, schon verheiratet …) -> HTTP 409 */
export class Konflikt extends Error {}
/** Nicht vorhanden -> HTTP 404 */
export class NichtGefunden extends Error {}
/** Angemeldet, aber nicht berechtigt -> HTTP 403 */
export class KeineBerechtigung extends Error {}
