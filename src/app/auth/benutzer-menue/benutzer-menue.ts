import { Component, ElementRef, inject, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService, ROLLEN_TEXT } from '../auth.service';

/** Kompaktes Benutzermenü oben rechts: Avatar → Rolle, Passwort, Verwaltung (Admin), Abmelden. */
@Component({
  selector: 'app-benutzer-menue',
  imports: [RouterLink],
  templateUrl: './benutzer-menue.html',
  styleUrl: './benutzer-menue.css',
  host: {
    '(document:click)': 'aussenKlick($event)',
    '(document:keydown.escape)': 'offen.set(false)',
  },
})
export class BenutzerMenue {
  protected readonly auth = inject(AuthService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly rollenText = ROLLEN_TEXT;

  readonly passwortAendern = output<void>();
  readonly offen = signal(false);

  aussenKlick(e: MouseEvent): void {
    if (this.offen() && !this.host.nativeElement.contains(e.target as Node)) this.offen.set(false);
  }
}
