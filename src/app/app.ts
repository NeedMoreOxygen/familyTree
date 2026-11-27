import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: '<router-outlet />',
  host: { '(window:pageshow)': 'seiteGezeigt($event)' },
})
export class App {
  /**
   * Holt der Browser die Seite mit "Zurück" aus seinem Speicher (bfcache), wird sie neu geladen.
   * So prüft der Server die Anmeldung erneut – nach dem Abmelden landet man auf der Anmeldeseite.
   */
  seiteGezeigt(e: PageTransitionEvent): void {
    if (e.persisted) location.reload();
  }
}
